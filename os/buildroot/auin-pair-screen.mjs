import { readFileSync } from 'node:fs';
import qrcode from './qrcode.cjs';

const { code, message } = JSON.parse(readFileSync('/var/lib/auin/cloud-status.json', 'utf8'));
console.log(message);
if (!/^[A-Za-z0-9_-]{22}$/.test(code ?? '')) process.exit(0);
const url = 'https://www.skinteractive.online/activate#code=' + code;
const qr = qrcode(0, 'M');
qr.addData(url);
qr.make();
const size = qr.getModuleCount();
const quiet = 4;
console.log('\nScan with your phone, or enter this code: ' + code);
for (let y = -quiet; y < size + quiet; y++) {
    let line = '';
    for (let x = -quiet; x < size + quiet; x++) {
        const dark = y >= 0 && y < size && x >= 0 && x < size && qr.isDark(y, x);
        line += (dark ? '\x1b[40m' : '\x1b[107m') + '  ';
    }
    console.log(line + '\x1b[0m');
}
