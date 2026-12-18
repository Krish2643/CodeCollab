# CodeCollab

CodeCollab is a collaborative HTML, CSS, and JavaScript editor. CodeMirror 5 is
bound to Yjs shared text documents, while Socket.IO transports document updates
and temporary presence information between room participants.

## Run locally

Use two terminals from the repository root.

Backend:

```powershell
cd backend
npm ci
npm start
```

Frontend:

```powershell
cd frontend
npm ci
npm start
```

The frontend starts at `http://localhost:3000`. Its
`REACT_APP_BACKEND_URL` setting should point to the backend, normally
`http://localhost:5000`. To test collaboration, open a second browser window,
join the same room ID, and use another username.

## Collaboration model

Each room has one Yjs document with shared HTML, CSS, and JavaScript text
fields. Yjs merges concurrent edits; Socket.IO relays Yjs updates and
awareness state. Awareness carries temporary participant and cursor information
and is not persisted.

Room documents currently live in backend memory. Code is lost when the backend
restarts or the last participant leaves; PostgreSQL persistence is not
implemented.

## Tests and build

Run backend collaboration tests with `npm test` from `backend`. Create a
production bundle with `npm run build` from `frontend`. The frontend's
Create React App test command is available, but this repository currently has
no frontend test files.
