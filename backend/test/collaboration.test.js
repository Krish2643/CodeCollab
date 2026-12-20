const assert = require('node:assert/strict');
const test = require('node:test');
const Y = require('yjs');
const { io: connectSocket } = require('socket.io-client');
const ACTIONS = require('../src/Actions');
const { createServer } = require('../server');

function applyUpdate(doc, update) {
    Y.applyUpdate(doc, update, 'remote');
}

function waitFor(predicate, timeoutMs = 3000) {
    const startedAt = Date.now();
    return new Promise((resolve, reject) => {
        function check() {
            if (predicate()) {
                resolve();
                return;
            }
            if (Date.now() - startedAt >= timeoutMs) {
                reject(new Error('Timed out waiting for collaboration state.'));
                return;
            }
            setTimeout(check, 10);
        }
        check();
    });
}

test('GET /test returns a test page', async (t) => {
    const testServer = await createTestServer(t);
    const response = await fetch(`${testServer.url}/test`);

    assert.equal(response.status, 200);
    assert.equal(await response.text(), 'this is test page');
});

async function createTestServer(t) {
    const instance = createServer();
    await new Promise((resolve, reject) => {
        instance.server.once('error', reject);
        instance.server.listen(0, '127.0.0.1', resolve);
    });

    const address = instance.server.address();
    const clients = [];
    t.after(async () => {
        clients.forEach((client) => client.disconnect());
        await instance.close();
    });

    return {
        url: `http://127.0.0.1:${address.port}`,
        connect: async (roomId, username) => {
            const socket = connectSocket(`http://127.0.0.1:${address.port}`, {
                autoConnect: false,
                reconnection: false,
                transports: ['websocket'],
            });
            clients.push(socket);
            const connected = new Promise((resolve, reject) => {
                socket.once('connect', resolve);
                socket.once('connect_error', reject);
            });
            socket.connect();
            await connected;

            const state = new Promise((resolve, reject) => {
                socket.once(ACTIONS.YJS_STATE, resolve);
                socket.once(ACTIONS.SYNC_ERROR, ({ message }) => reject(new Error(message)));
            });
            socket.emit(ACTIONS.JOIN, { roomId, username });
            const { update } = await state;
            const doc = new Y.Doc();
            applyUpdate(doc, update);
            socket.on(ACTIONS.YJS_UPDATE, ({ update: remoteUpdate }) => {
                applyUpdate(doc, remoteUpdate);
            });
            doc.on('update', (localUpdate, origin) => {
                if (origin !== 'remote') {
                    socket.emit(ACTIONS.YJS_UPDATE, { roomId, update: localUpdate });
                }
            });
            socket.emit(ACTIONS.YJS_UPDATE, {
                roomId,
                update: Y.encodeStateAsUpdate(doc),
            });
            return { socket, doc };
        },
    };
}

test('concurrent insertions and deletions converge across Yjs documents', () => {
    const source = new Y.Doc();
    source.getText('html').insert(0, 'ab');
    const initialState = Y.encodeStateAsUpdate(source);
    const first = new Y.Doc();
    const second = new Y.Doc();
    applyUpdate(first, initialState);
    applyUpdate(second, initialState);

    const firstUpdates = [];
    const secondUpdates = [];
    first.on('update', (update) => { firstUpdates.push(update); });
    second.on('update', (update) => { secondUpdates.push(update); });
    first.getText('html').insert(1, 'X');
    second.getText('html').insert(1, 'Y');

    const firstUpdate = firstUpdates[0];
    const secondUpdate = secondUpdates[0];
    applyUpdate(first, secondUpdate);
    applyUpdate(second, firstUpdate);
    applyUpdate(first, secondUpdate);
    assert.equal(first.getText('html').toString(), second.getText('html').toString());
    assert.match(first.getText('html').toString(), /X/);
    assert.match(first.getText('html').toString(), /Y/);

    const firstDelete = new Y.Doc();
    const secondDelete = new Y.Doc();
    applyUpdate(firstDelete, initialState);
    applyUpdate(secondDelete, initialState);
    const firstDeleteUpdates = [];
    const secondDeleteUpdates = [];
    firstDelete.on('update', (update) => { firstDeleteUpdates.push(update); });
    secondDelete.on('update', (update) => { secondDeleteUpdates.push(update); });
    firstDelete.getText('html').delete(0, 1);
    secondDelete.getText('html').delete(1, 1);
    applyUpdate(firstDelete, secondDeleteUpdates[0]);
    applyUpdate(secondDelete, firstDeleteUpdates[0]);
    assert.equal(firstDelete.getText('html').toString(), '');
    assert.equal(firstDelete.getText('html').toString(), secondDelete.getText('html').toString());

    source.destroy();
    first.destroy();
    second.destroy();
    firstDelete.destroy();
    secondDelete.destroy();
});

test('Socket.IO rooms relay concurrent edits and provide current state to late joiners', async (t) => {
    const testServer = await createTestServer(t);
    const first = await testServer.connect('shared-room', 'first');
    const second = await testServer.connect('shared-room', 'second');

    first.doc.getText('html').insert(0, 'base');
    await waitFor(() => second.doc.getText('html').toString() === 'base');

    first.doc.getText('html').insert(2, 'A');
    second.doc.getText('html').insert(2, 'B');
    await waitFor(() => (
        first.doc.getText('html').toString() === second.doc.getText('html').toString() &&
        first.doc.getText('html').toString().includes('A') &&
        first.doc.getText('html').toString().includes('B')
    ));

    const lateJoiner = await testServer.connect('shared-room', 'late');
    assert.equal(
        lateJoiner.doc.getText('html').toString(),
        first.doc.getText('html').toString()
    );

    first.doc.destroy();
    second.doc.destroy();
    lateJoiner.doc.destroy();
});
