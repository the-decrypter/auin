// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

contract AuinRegistry {
    mapping(address owner => mapping(bytes32 workerId => bool active)) public memberships;

    event WorkerJoined(address indexed owner, bytes32 indexed workerId);
    event WorkerLeft(address indexed owner, bytes32 indexed workerId);

    error InvalidWorker();
    error AlreadyJoined();
    error NotJoined();

    function join(bytes32 workerId) external {
        if (workerId == bytes32(0)) revert InvalidWorker();
        if (memberships[msg.sender][workerId]) revert AlreadyJoined();
        memberships[msg.sender][workerId] = true;
        emit WorkerJoined(msg.sender, workerId);
    }

    function leave(bytes32 workerId) external {
        if (!memberships[msg.sender][workerId]) revert NotJoined();
        delete memberships[msg.sender][workerId];
        emit WorkerLeft(msg.sender, workerId);
    }
}
