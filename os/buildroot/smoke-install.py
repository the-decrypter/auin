#!/usr/bin/env python3
"""Install AUIN to a disposable disk, then boot and complete local setup."""
import json
import pathlib
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from contextlib import contextmanager

CODE = "/usr/share/OVMF/OVMF_CODE_4M.fd"
VARS = "/usr/share/OVMF/OVMF_VARS_4M.fd"
IMAGE = pathlib.Path(sys.argv[1]).resolve()


@contextmanager
def boot(work, name, drives):
    log = work / (name + ".log")
    monitor = work / (name + ".qmp")
    nvram = work / (name + ".fd")
    shutil.copyfile(VARS, nvram)
    args = [
        "qemu-system-x86_64", "-machine", "q35", "-smp", "2", "-m", "1024",
        "-display", "none", "-monitor", "none", "-nic", "none",
        "-qmp", f"unix:{monitor},server=on,wait=off", "-serial", f"file:{log}",
        "-drive", f"if=pflash,format=raw,readonly=on,file={CODE}",
        "-drive", f"if=pflash,format=raw,file={nvram}",
    ]
    for drive in drives:
        args += ["-drive", drive]
    vm = subprocess.Popen(args)
    try:
        yield vm, monitor, log
    except BaseException:
        if log.exists():
            print(log.read_text(errors="replace"), file=sys.stderr)
        raise
    finally:
        if vm.poll() is None:
            vm.terminate()
        vm.wait(timeout=15)


def wait_marker(vm, log, marker):
    deadline = time.monotonic() + 150
    while time.monotonic() < deadline:
        if log.exists() and marker in log.read_text(errors="replace"):
            return
        if vm.poll() is not None:
            break
        time.sleep(0.3)
    raise RuntimeError(f"VM did not report {marker}")


def type_text(monitor, text):
    with socket.socket(socket.AF_UNIX) as connection:
        connection.settimeout(10)
        connection.connect(str(monitor))
        with connection.makefile("rwb") as wire:
            json.loads(wire.readline())

            def execute(name, arguments=None):
                request = {"execute": name}
                if arguments:
                    request["arguments"] = arguments
                wire.write(json.dumps(request).encode() + b"\n")
                wire.flush()
                while True:
                    result = json.loads(wire.readline())
                    if "error" in result:
                        raise RuntimeError(result["error"])
                    if "return" in result:
                        return

            execute("qmp_capabilities")
            for char in text:
                key = {" ": "spc", "\n": "ret", "-": "minus"}.get(char, char)
                execute("human-monitor-command", {"command-line": f"sendkey {key}"})
                time.sleep(0.16)


with tempfile.TemporaryDirectory(prefix="auin-") as temp:
    work = pathlib.Path(temp)
    target = work / "target.qcow2"
    subprocess.run(["qemu-img", "create", "-f", "qcow2", str(target), "16G"], check=True)
    disk = f"file={target},if=virtio,format=qcow2"
    with boot(work, "install", [f"file={IMAGE},if=virtio,format=raw,snapshot=on", disk]) as (vm, control, log):
        wait_marker(vm, log, "AUIN_INSTALL_SELECT")
        type_text(control, "vdb\n")
        wait_marker(vm, log, "AUIN_INSTALL_CONFIRM")
        type_text(control, "erase vdb\n")
        wait_marker(vm, log, "AUIN_INSTALL_VERIFIED")
        type_text(control, "\n")
        if vm.wait(timeout=30) != 0:
            raise RuntimeError("Installer failed to shut down cleanly")
    with boot(work, "installed", [disk]) as (vm, control, log):
        wait_marker(vm, log, "AUIN_FIRST_START")
        type_text(control, "auin-test\n")
        wait_marker(vm, log, "AUIN_FIRST_START_COMPLETE")
    print("AUIN installed, verified, booted without installer media, and accepted first-run setup.")
