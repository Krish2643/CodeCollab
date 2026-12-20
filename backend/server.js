const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const Y = require('yjs');
const {
    Awareness,
    applyAwarenessUpdate,
    encodeAwarenessUpdate,
    removeAwarenessStates,
} = require('y-protocols/awareness');
const ACTIONS = require('./src/Actions');

function createServer() {
    const app = express();
    const server = http.createServer(app);
    const io = new Server(server);
    const rooms = new Map();
    const userSocketMap = new Map();

    function getRoom(roomId) {
        let room = rooms.get(roomId);
        if (room) {
            return room;
        }

        const doc = new Y.Doc();
        const awareness = new Awareness(doc);
        awareness.setLocalState(null);
        room = {
            doc,
            awareness,
            awarenessSockets: new Map(),
        };
        rooms.set(roomId, room);

        awareness.on('update', ({ added, updated, removed }, origin) => {
            const changedClients = [...added, ...updated, ...removed];
            if (changedClients.length === 0) {
                return;
            }

            if (origin && origin.id) {
                let clientIds = room.awarenessSockets.get(origin.id);
                if (!clientIds) {
                    clientIds = new Set();
                    room.awarenessSockets.set(origin.id, clientIds);
                }
                added.concat(updated).forEach((clientId) => clientIds.add(clientId));
                removed.forEach((clientId) => clientIds.delete(clientId));
                if (clientIds.size === 0) {
                    room.awarenessSockets.delete(origin.id);
                }
            }

            const update = encodeAwarenessUpdate(awareness, changedClients);
            let target = io.to(roomId);
            if (origin && origin.id) {
                target = target.except(origin.id);
            }
            target.emit(ACTIONS.AWARENESS_UPDATE, { update });
        });

        return room;
    }

    function getAllConnectedClients(roomId) {
        return Array.from(io.sockets.adapter.rooms.get(roomId) || []).map((socketId) => ({
            socketId,
            username: userSocketMap.get(socketId),
        }));
    }

    function emitSyncError(socket, message) {
        socket.emit(ACTIONS.SYNC_ERROR, { message });
    }

    function getJoinedRoom(socket, requestedRoomId) {
        const roomId = socket.data.roomId;
        if (
            !roomId ||
            roomId !== requestedRoomId ||
            !socket.rooms.has(roomId) ||
            !rooms.has(roomId)
        ) {
            emitSyncError(socket, 'Join the room before sending collaboration updates.');
            return null;
        }
        return rooms.get(roomId);
    }

    io.on('connection', (socket) => {
        socket.on(ACTIONS.JOIN, (payload) => {
            const { roomId, username } = payload || {};
            if (
                typeof roomId !== 'string' ||
                roomId.trim().length === 0 ||
                roomId.length > 128 ||
                typeof username !== 'string' ||
                username.trim().length === 0 ||
                username.length > 40
            ) {
                emitSyncError(socket, 'A valid room ID and username are required.');
                return;
            }

            const normalizedRoomId = roomId.trim();
            const normalizedUsername = username.trim();
            if (socket.data.roomId === normalizedRoomId && socket.rooms.has(normalizedRoomId)) {
                return;
            }
            if (socket.data.roomId && socket.data.roomId !== normalizedRoomId) {
                emitSyncError(socket, 'This connection has already joined a different room.');
                return;
            }

            const room = getRoom(normalizedRoomId);
            socket.data.roomId = normalizedRoomId;
            socket.data.username = normalizedUsername;
            userSocketMap.set(socket.id, normalizedUsername);
            socket.join(normalizedRoomId);

            socket.emit(ACTIONS.YJS_STATE, {
                update: Y.encodeStateAsUpdate(room.doc),
                awareness: encodeAwarenessUpdate(
                    room.awareness,
                    Array.from(room.awareness.getStates().keys())
                ),
            });

            const clients = getAllConnectedClients(normalizedRoomId);
            io.to(normalizedRoomId).emit(ACTIONS.JOINED, {
                clients,
                username: normalizedUsername,
                socketId: socket.id,
            });
        });

        socket.on(ACTIONS.YJS_UPDATE, (payload) => {
            const { roomId, update } = payload || {};
            const room = getJoinedRoom(socket, roomId);
            if (!room) {
                return;
            }
            if (!(update instanceof Uint8Array)) {
                emitSyncError(socket, 'Invalid Yjs document update.');
                return;
            }

            try {
                Y.applyUpdate(room.doc, update, socket);
                socket.to(socket.data.roomId).emit(ACTIONS.YJS_UPDATE, { update });
            } catch (error) {
                console.error('Rejected invalid Yjs document update:', error);
                emitSyncError(socket, 'The document update could not be applied.');
            }
        });

        socket.on(ACTIONS.AWARENESS_UPDATE, (payload) => {
            const { roomId, update } = payload || {};
            const room = getJoinedRoom(socket, roomId);
            if (!room) {
                return;
            }
            if (!(update instanceof Uint8Array)) {
                emitSyncError(socket, 'Invalid awareness update.');
                return;
            }

            try {
                applyAwarenessUpdate(room.awareness, update, socket);
            } catch (error) {
                console.error('Rejected invalid awareness update:', error);
                emitSyncError(socket, 'The presence update could not be applied.');
            }
        });

        socket.on('disconnecting', () => {
            for (const roomId of socket.rooms) {
                if (roomId === socket.id) {
                    continue;
                }

                const room = rooms.get(roomId);
                const clientIds = room && room.awarenessSockets.get(socket.id);
                if (clientIds && clientIds.size > 0) {
                    removeAwarenessStates(room.awareness, Array.from(clientIds), socket);
                }
                if (room) {
                    room.awarenessSockets.delete(socket.id);
                }

                socket.to(roomId).emit(ACTIONS.DISCONNECTED, {
                    socketId: socket.id,
                    username: userSocketMap.get(socket.id),
                });
            }
        });

        socket.on('disconnect', () => {
            userSocketMap.delete(socket.id);
            const roomId = socket.data.roomId;
            const roomSockets = roomId && io.sockets.adapter.rooms.get(roomId);
            if (roomId && (!roomSockets || roomSockets.size === 0)) {
                const room = rooms.get(roomId);
                if (room) {
                    room.awareness.destroy();
                    room.doc.destroy();
                    rooms.delete(roomId);
                }
            }
        });
    });

    app.get('/hello', (req, res) => {
        res.send('this is home page');
    });

    app.get('/test', (req, res) => {
        res.send('this is test page');
    });

    return {
        app,
        server,
        io,
        close: () => new Promise((resolve) => io.close(resolve)),
    };
}

if (require.main === module) {
    const { server } = createServer();
    const PORT = process.env.PORT || 5000;
    server.listen(PORT, () => console.log(`Listening on port ${PORT}`));
}

module.exports = { createServer };
