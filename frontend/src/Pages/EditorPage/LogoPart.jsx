import React, { useEffect, useState } from 'react';
import * as Y from 'yjs';
import logo from '../../img/logo.png';
import Clients from '../../Components/Clients';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { initSocket } from '../../socket';
import InputPart from './InputPart';
import toast from 'react-hot-toast';
import OutputPart from './OutputPart';
import SocketIOProvider from '../../collaboration/SocketIOProvider';

const LogoPart = () => {
    const location = useLocation();
    const reactNavigator = useNavigate();
    const { roomId } = useParams();
    const username = location.state?.username;

    const [clients, setClients] = useState([]);
    const [collaboration, setCollaboration] = useState(null);
    const [isSynced, setIsSynced] = useState(false);
    const [html, setHtml] = useState('');
    const [css, setCss] = useState('');
    const [js, setJs] = useState('');

    useEffect(() => {
        if (!username) {
            return undefined;
        }

        let disposed = false;
        let socket;
        let doc;
        let provider;

        const connect = async () => {
            doc = new Y.Doc();
            try {
                socket = await initSocket();
                if (disposed) {
                    socket.disconnect();
                    doc.destroy();
                    return;
                }

                provider = new SocketIOProvider(socket, doc, roomId, username, {
                    onClients: setClients,
                    onJoined: (joinedUsername) => {
                        toast.success(`${joinedUsername} joined the room.`);
                    },
                    onClientDisconnected: (socketId, disconnectedUsername) => {
                        toast.success(`${disconnectedUsername} left the room.`);
                        setClients((currentClients) =>
                            currentClients.filter((client) => client.socketId !== socketId)
                        );
                    },
                    onSyncChange: setIsSynced,
                    onSyncError: (message) => toast.error(message),
                    onConnectionError: () => {
                        toast.error('Socket connection failed; retrying...');
                    },
                    onError: (error) => {
                        console.error('Collaboration error:', error);
                        toast.error('Collaboration synchronization failed.');
                    },
                });
                setCollaboration({ doc, provider });
            } catch (error) {
                console.error('Socket connection failed:', error);
                toast.error('Could not connect to the collaboration server.');
                reactNavigator('/');
            }
        };

        setCollaboration(null);
        setIsSynced(false);
        setClients([]);
        connect();

        return () => {
            disposed = true;
            if (provider) {
                provider.destroy();
            }
            if (socket) {
                socket.disconnect();
            }
            if (doc) {
                doc.destroy();
            }
        };
    }, [roomId, username, reactNavigator]);

    if (!username) {
        return <Navigate to="/" replace />;
    }

    async function copyRoomId() {
        try {
            await navigator.clipboard.writeText(roomId);
            toast.success('Room ID has been copied to your clipboard');
        } catch {
            toast.error('Could not copy the Room ID');
        }
    }

    function leaveRoom() {
        reactNavigator('/');
    }

    return (
        <>
            <div className="editorpage-logo-part">
                <div>
                    <img src={logo} className="editorpage-logo" alt="logo" />
                </div>
                <div className="clientsList">
                    {clients.map((client) => (
                        <Clients key={client.socketId} username={client.username} />
                    ))}
                </div>
                <div className="editorpage-btn">
                    <button className="btnn copyBtn" onClick={copyRoomId}>Copy ROOM ID</button>
                    <button className="btnn leaveBtn" onClick={leaveRoom}>Leave</button>
                </div>
            </div>
            {collaboration && isSynced ? (
                <InputPart
                    doc={collaboration.doc}
                    awareness={collaboration.provider.awareness}
                    onHtmlCodeChange={setHtml}
                    onCssCodeChange={setCss}
                    onJsCodeChange={setJs}
                />
            ) : (
                <div className="editorpage-sync-status" role="status">
                    Connecting to room...
                </div>
            )}
            <OutputPart htmlcode={html} csscode={css} jscode={js} />
        </>
    );
};

export default LogoPart;
