Fleet Flow - Windows-friendly source package

This archive contains the complete project source and configuration files. Dependency folders (node_modules) and local .env files are intentionally excluded to avoid Windows path-length errors and to avoid distributing local credentials.

Setup:
1. Extract this ZIP to a short path, for example C:\FleetFlow.
2. Copy backend\.env.example to backend\.env and fill in your local values.
3. Copy frontend\.env.example to frontend\.env and fill in your local values.
4. Open a terminal in backend and run: npm install
5. Open another terminal in frontend and run: npm install
6. Start the backend and frontend using the scripts in their package.json files.

The package-lock.json files are included so npm can install the locked dependency versions.
