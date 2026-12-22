# DevOS Windows Local Companion

Lightweight local bridge that connects your Windows 10/11 workstation to DevOS with strict security boundaries.

## Capabilities
- Detects local Windows runtimes (`node`, `npm`, `git`, `python`, `docker`, `ollama`, `winget`)
- Enforces explicit directory allowlisting (`DEVOS_ALLOWED_DIRS`)
- Flags sensitive commands and system installs for explicit user approval
- Bridges local Ollama models to the DevOS Unified AI Gateway

## Running Locally
```powershell
$env:DEVOS_URL="https://your-devos-url"
$env:DEVOS_PAIRING_CODE="DEV-XXX-XXX"
$env:DEVOS_ALLOWED_DIRS="C:\Projects\my-app"
npm start
```

Generate a fresh pairing code inside DevOS under **Local Companion**.
