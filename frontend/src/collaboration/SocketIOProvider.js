import * as Y from 'yjs';
import {
    Awareness,
    applyAwarenessUpdate,
    encodeAwarenessUpdate,
} from 'y-protocols/awareness.js';
import ACTIONS from '../Actions';

const USER_COLORS = ['#e06c75', '#61afef', '#98c379', '#c678dd', '#e5c07b', '#56b6c2'];

function toUint8Array(value) {
    if (value instanceof Uint8Array) {
        return value;
    }
    if (value instanceof ArrayBuffer) {
        return new Uint8Array(value);
    }
    if (ArrayBuffer.isView(value)) {
        return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    }
    return null;
}

function getUserColor(username) {
    let hash = 0;
    for (let index = 0; index < username.length; index += 1) {
        hash = (hash * 31 + username.charCodeAt(index)) | 0;
    }
    return USER_COLORS[Math.abs(hash) % USER_COLORS.length];
}

export default class SocketIOProvider {
    constructor(socket, doc, roomId, username, callbacks = {}) {
        this.socket = socket;
        this.doc = doc;
        this.roomId = roomId;
        this.callbacks = callbacks;
        this.synced = false;
        this.awareness = new Awareness(doc);
        this.awareness.setLocalStateField('user', {
            name: username,
            color: getUserColor(username),
        });

        this.handleConnect = this.handleConnect.bind(this);
        this.handleConnectError = this.handleConnectError.bind(this);
        this.handleDisconnect = this.handleDisconnect.bind(this);
        this.handleState = this.handleState.bind(this);
        this.handleDocumentUpdate = this.handleDocumentUpdate.bind(this);
        this.handleRemoteDocumentUpdate = this.handleRemoteDocumentUpdate.bind(this);
        this.handleAwarenessUpdate = this.handleAwarenessUpdate.bind(this);
        this.handleRemoteAwarenessUpdate = this.handleRemoteAwarenessUpdate.bind(this);
        this.handleJoined = this.handleJoined.bind(this);
        this.handleDisconnected = this.handleDisconnected.bind(this);
        this.handleSyncError = this.handleSyncError.bind(this);

        socket.on('connect', this.handleConnect);
        socket.on('connect_error', this.handleConnectError);
        socket.on('disconnect', this.handleDisconnect);
        socket.on(ACTIONS.YJS_STATE, this.handleState);
        socket.on(ACTIONS.YJS_UPDATE, this.handleRemoteDocumentUpdate);
        socket.on(ACTIONS.AWARENESS_UPDATE, this.handleRemoteAwarenessUpdate);
        socket.on(ACTIONS.JOINED, this.handleJoined);
        socket.on(ACTIONS.DISCONNECTED, this.handleDisconnected);
        socket.on(ACTIONS.SYNC_ERROR, this.handleSyncError);
        doc.on('update', this.handleDocumentUpdate);
        this.awareness.on('update', this.handleAwarenessUpdate);

        if (socket.connected) {
            this.handleConnect();
        }
    }

    handleConnect() {
        this.synced = false;
        this.callbacks.onSyncChange?.(false);
        this.socket.emit(ACTIONS.JOIN, {
            roomId: this.roomId,
            username: this.awareness.getLocalState()?.user?.name,
        });
    }

    handleDisconnect() {
        this.synced = false;
        this.callbacks.onSyncChange?.(false);
    }

    handleConnectError(error) {
        this.callbacks.onConnectionError?.(error);
    }

    handleState({ update, awareness } = {}) {
        const documentUpdate = toUint8Array(update);
        const awarenessUpdate = toUint8Array(awareness);
        if (!documentUpdate) {
            this.handleSyncError({ message: 'Received an invalid room state.' });
            return;
        }

        try {
            Y.applyUpdate(this.doc, documentUpdate, this);
            if (awarenessUpdate && awarenessUpdate.length > 0) {
                applyAwarenessUpdate(this.awareness, awarenessUpdate, this);
            }
        } catch (error) {
            this.callbacks.onError?.(error);
            return;
        }

        this.synced = true;
        this.socket.emit(ACTIONS.YJS_UPDATE, {
            roomId: this.roomId,
            update: Y.encodeStateAsUpdate(this.doc),
        });
        this.socket.emit(ACTIONS.AWARENESS_UPDATE, {
            roomId: this.roomId,
            update: encodeAwarenessUpdate(this.awareness, [this.doc.clientID]),
        });
        this.callbacks.onSyncChange?.(true);
    }

    handleDocumentUpdate(update, origin) {
        if (origin === this || !this.synced || !this.socket.connected) {
            return;
        }
        this.socket.emit(ACTIONS.YJS_UPDATE, { roomId: this.roomId, update });
    }

    handleRemoteDocumentUpdate({ update } = {}) {
        const documentUpdate = toUint8Array(update);
        if (!documentUpdate) {
            this.handleSyncError({ message: 'Received an invalid document update.' });
            return;
        }
        try {
            Y.applyUpdate(this.doc, documentUpdate, this);
        } catch (error) {
            this.callbacks.onError?.(error);
        }
    }

    handleAwarenessUpdate({ added, updated, removed }, origin) {
        if (origin === this || !this.synced || !this.socket.connected) {
            return;
        }
        const changedClients = [...added, ...updated, ...removed];
        if (changedClients.length === 0) {
            return;
        }
        this.socket.emit(ACTIONS.AWARENESS_UPDATE, {
            roomId: this.roomId,
            update: encodeAwarenessUpdate(this.awareness, changedClients),
        });
    }

    handleRemoteAwarenessUpdate({ update } = {}) {
        const awarenessUpdate = toUint8Array(update);
        if (!awarenessUpdate) {
            this.handleSyncError({ message: 'Received an invalid presence update.' });
            return;
        }
        try {
            applyAwarenessUpdate(this.awareness, awarenessUpdate, this);
        } catch (error) {
            this.callbacks.onError?.(error);
        }
    }

    handleJoined({ clients, username }) {
        this.callbacks.onClients?.(clients || []);
        if (username && username !== this.awareness.getLocalState()?.user?.name) {
            this.callbacks.onJoined?.(username);
        }
    }

    handleDisconnected({ socketId, username }) {
        this.callbacks.onClientDisconnected?.(socketId, username);
    }

    handleSyncError({ message } = {}) {
        this.callbacks.onSyncError?.(message || 'Collaboration synchronization failed.');
    }

    destroy() {
        this.awareness.setLocalState(null);
        this.socket.off('connect', this.handleConnect);
        this.socket.off('connect_error', this.handleConnectError);
        this.socket.off('disconnect', this.handleDisconnect);
        this.socket.off(ACTIONS.YJS_STATE, this.handleState);
        this.socket.off(ACTIONS.YJS_UPDATE, this.handleRemoteDocumentUpdate);
        this.socket.off(ACTIONS.AWARENESS_UPDATE, this.handleRemoteAwarenessUpdate);
        this.socket.off(ACTIONS.JOINED, this.handleJoined);
        this.socket.off(ACTIONS.DISCONNECTED, this.handleDisconnected);
        this.socket.off(ACTIONS.SYNC_ERROR, this.handleSyncError);
        this.doc.off('update', this.handleDocumentUpdate);
        this.awareness.off('update', this.handleAwarenessUpdate);
        this.awareness.destroy();
    }
}
