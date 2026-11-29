# Assembly Review

Finds gaps in CAD assemblies before release: **interference, misalignment, tight fit, gap too large**, with limits you set.
Import a STEP file from Creo or SolidWorks. The tool splits it into its groups, checks each group, then checks the joints between groups.

Desktop app (Electron). Analysis runs on the user's PC; CAD files are never uploaded.
The only outside connection is a license check against your own license server.

## What it does

- Recovers the assembly's groups and sub-groups from the STEP structure, and reports issues at the group where the two parts meet.
- Rules you control: type, which parts or groups, limit (mm or inches). Example: "gap more than 0.5 in between Seal and Cover".
- **Review status**: waive an issue or mark it "Needs fix", with a note. Kept per assembly on this PC, and survives reloads.
- **Compare revision**: load an older STEP and see issues that are NEW and issues that are RESOLVED.
- **Export** all issues as CSV, or as an HTML report (print it to PDF).
- Mesh accuracy 0.2 / 0.05 / 0.02 mm. Gaps close to the mesh accuracy are not reliable; check critical fits in CAD.

## Repository layout

| Path | What it is |
|---|---|
| `app/` | The page, CAD reader (OpenCascade WASM), analysis engine (`engine.js`), 3D view |
| `main.js`, `preload.js`, `license.js`, `license.html` | Electron shell, network lockdown, licensing client |
| `license-server/` | License server (Node, no dependencies), key tools, tests |
| `setup-demo.js` | One-command local trial |
| `.github/workflows/build.yml` | Runs the tests, builds the Windows installer |
| `installer.nsi` | Fallback installer script, only needed when building on Linux. Not used by the normal build |

## Try it on one PC

```
npm install
npm run setup-demo        # makes a demo key pair and license key
npm run license-server    # leave running
npm start                 # enter the key it printed
```

Without the license: open `app/index.html` through any local web server to try the analysis alone (e.g. `cd app && python -m http.server`).

## Build the installer

GitHub builds it. Push to `main`, open the **Actions** tab, and download `AssemblyReview-Setup` from the run.
Push a tag like `v0.2.0` and the installer is attached to a GitHub Release.

Or build on a Windows PC: `npm install` then `npm run dist`.

## Going to production

1. **Make your own signing key pair** on the server that will host licensing:
   `cd license-server && node keygen.js`. Keep `private.pem` on that server only. Never commit it (it is in `.gitignore`).
2. **Commit the public key** as `public.pem` in the repo root (or set a `LICENSE_PUBLIC_KEY` Actions secret).
3. **Set the server address**: edit `config.json`, or set an Actions variable `LICENSE_SERVER_URL`. Use HTTPS behind a reverse proxy.
4. **Create keys**: `node license-server/addkey.js "Team name" 5 2027-12-31`. Revoke with `"active": false` in `licenses.json`.
5. **Sign the installer** to remove the SmartScreen warning: add `CSC_LINK` and `CSC_KEY_PASSWORD` Actions secrets (a code-signing certificate).

Change the server address without rebuilding: put `config.override.json` next to the app, or `config.json` in `%APPDATA%\Assembly Review\`.

## Tests

`npm test` runs 16 checks on licensing: valid, expired, revoked, seat limit, tampered token, token copied to another PC,
offline grace period (7 days), clock rollback. CI runs them on every push.

## Known limits

- Client-side licensing can be bypassed by someone with local admin rights. It is meant to keep honest users within terms.
- The machine id comes from hostname, network card and CPU; big changes need a seat freed.
- The 3D view needs WebGL (software fallback is slower).
- Only round holes and shafts are checked for misalignment.
- Mesh-based analysis. An exact-geometry check (OpenCascade on a Python service) is planned.
- Review status is stored on each PC, not shared across a team yet.
