# BISCORD

A real-time, Discord-style chat web app written entirely in **BSL (Bonezegei Scripting Language)**. A single script, `app.bzg`, serves the web pages, relays live chat over WebSockets, manages user accounts and stores all chat history in a SQLite database. No Node.js is needed to run it.

---

## 1. Project Description

BISCORD lets people on the same network sign up, log in and chat in real time in themed channels from any phone or laptop browser.

### Features

- **Accounts**: sign up and log in with a username (2–16 characters, case-insensitive and unique) and a password.
- **Four channels**: `#general`, `#random`, `#help` and `#memes`.
- **Live messaging**: messages are broadcast to everyone through the WebSocket server (limit: 300 characters per message).
- **Edit and delete your own messages**: hover over one of your messages (or look under it on a phone) to edit it or delete it. Edited messages show an "(edited)" note. Nobody else can edit or delete your messages: the server enforces it (see below).
- **Reply to messages**: hover over any message (or look under it on a phone) and click the reply arrow. A "Replying to ..." bar appears above the message box (Esc or the cross cancels it). The sent message shows a small quote of the original; click the quote to jump to it. If the original was deleted, the quote says so. Replies are saved with the message (`messages.reply_to`, added automatically) and come back with the history. The server only keeps a reply if the original exists in the same channel.
- **Text formatting**: bold, normal weight, italic, underline, strikethrough, highlight, font colour, `inline code`, multi-line code blocks, quotes and spoilers. Type the markers yourself or select text and use the toolbar / shortcuts (see *Text formatting* below).
- **Chat history**: messages are saved in SQLite. The newest 100 messages per channel are loaded after login or a server restart.
- **Picture sharing**: attach or drag-and-drop images (JPEG, PNG, GIF, WebP). They are compressed in the browser, sent in chunks, saved in the database and reloaded when they scroll into view.
- **Typing indicator**: see who is typing in each channel.
- **@mention suggestions**: type `@` in the message box to see everyone with an account (online first, then offline). Keep typing and the list narrows to matching names. Use Up/Down and Enter or Tab (or the mouse) to insert a name, Esc to close.
- **Profile cards**: click your own user card (bottom left) to see and edit your profile, or click any member in the panel to see theirs. A profile has a username, profile picture, backdrop, thought bubble, bio, up to 3 links and a card colour. Only you can change your own (see below).
- **Account settings**: change your username and / or password in a pop-up of its own (lock button next to Log out, or the **Account** button on your own profile card), separate from the profile card where you edit your bio, backdrop and picture. You must type your current password, and before anything is saved a second pop-up shows a summary ("alice -> Alicia", "password: new") and asks you to accept. Everybody sees your new username straight away.
- **Member panel**: shows who is online and how many accounts are registered.
- **Connection console**: a collapsible panel in the chat page that shows the raw packets, handy for debugging.
- **Animated log in / sign up switch**: changing tabs plays a choreographed animation on the whole card: the tab fills with yellow from where you clicked and pops confetti, the mascot jumps and flips, the letters of BISCORD hop in a colour wave, the card lifts off its shadow, the tagline words fly out and in, and the form fields fly out one by one while the card springs to its new height. It can be interrupted at any time, and is skipped when the system has "reduce motion" turned on. The code is in `public/scripts/login.js`, the supporting styles at the end of `public/style.css`.
- **Responsive layout**: works on phones and desktops.

### How it works

The server is one BSL program listening on **port 8000** (or on 443 with HTTPS for `https://localhost`; see [section 4](#4-google--github-sign-in-and-voice--video-calls-lab-3)). The same port handles both plain HTTP (pages and assets) and WebSocket traffic (chat, accounts, history). Everything the clients send is a text packet shaped like:

```
TYPE|id|name|payload
```

| Packet (client → server) | Purpose |
| --- | --- |
| `SIGNUP`, `LOGIN` | Create an account / log in |
| `RESUME` | Chat page asks "is this tab still logged in?" |
| `LOGOUT` | Forget this login |
| `HISTORY` | Request saved messages |
| `USERS` | Request the list of registered accounts |
| `SAVE` | Store a chat message (the message id can be `id~replyToId` for a reply) |
| `EDIT` / `DELETE` | Edit or delete a saved message (author only, checked by the server) |
| `IMGH` / `IMGC` / `IMGGET` | Send a picture (header, chunks) / request a saved picture |
| `PROFGET` / `PFGET` | Open someone's profile card / fetch their profile picture or backdrop |
| `PROFF` / `PROFDONE` | Change one of your own profile fields / finish and announce the change (`PROFCHG` goes to everybody) |
| `PFUH` / `PFUC` / `PFUDEL` | Upload (header, pieces) or remove your profile picture or backdrop |
| `ACCTF` / `ACCTDO` | Account settings: send your current password, new username and new password (`ACCTF`, one field per packet), then apply them (`ACCTDO`). The server answers `ACCTOK` or `ACCTERR`, and announces a username change to everybody with `NAMECHG` |

Anything else is treated as live chat and broadcast to all connected clients. The server announces accepted edits and deletes to everyone with `EDITED` and `DELETED` packets, and ignores any client that tries to send those itself. The server replies to account and history requests only to the requesting client.

### Schematic diagram


![BISCORD schematic diagram](docs/Schematic_Diagram.jpg)

The diagram shows how the pieces fit together:

1. **Browser clients** (HTML, CSS and JavaScript) talk to the server over HTTP and WebSocket on port 8000.
2. A user must first log in or register. **Login Auth** verifies the credentials against the **BSL_SQLite database**.
3. Once verified, the user can access the services inside `app.bzg` (the Bonezegei server):
   - **Live relay**: `onData` to `sendAll` broadcasts chat packets to everyone.
   - **Page Server**: `server.get` serves the login page, chat page and assets.
   - **Accounts**: `SIGNUP` and `LOGIN` packets, backed by the user table (username, password).
   - **Chat History**: `SAVE` and `HISTORY` packets, backed by the messages table (foreign keys to both user and channel, timestamp, text) and the channel table.
   - **Picture**: `IMGH`, `IMGC` and `IMGGET` packets. Pictures are converted to Base64 for transfer and converted back to a photo when requested.


### Database Schematic diagram

![Database Schematic](docs/database_schematic.png)

### UI design (Figma)

The interface was designed in Figma before it was built. The screenshot below shows the design file, with frames for the schematic diagram, the login page, the register page, the general chat and the voice chat lounge.

![BISCORD Figma design file](docs/Figma_Design.png)


### Text formatting

Formatting is stored **inside the message text** as small markers, so the server and database are unchanged and older messages look exactly as before. The code is in `public/scripts/format.js` (parser, toolbar, shortcuts), the toolbar and preview sit above the message box in `public/chat.html`, and the styles are in the "TEXT FORMATTING" part at the end of `public/style.css`. Everything is built with `createElement` / `textContent`, never `innerHTML`, so a message cannot inject HTML or CSS.

| Effect | Type this | Shortcut |
| --- | --- | --- |
| **Bold** | `**text**` | Ctrl+B |
| Normal weight (lighter than the usual message text) | `[n]text[/n]` | toolbar **N** |
| *Italic* | `*text*` or `_text_` | Ctrl+I |
| Underline | `__text__` | Ctrl+U |
| Strikethrough | `~~text~~` | Ctrl+Shift+X |
| Highlight | `==text==` | Ctrl+Shift+H |
| Font colour | `[c=red]text[/c]` (a name, or `#rgb` / `#rrggbb`) | toolbar **A** |
| `Inline code` | `` `text` `` | Ctrl+E |
| Code block | ```` ```js ```` + new line + code + ```` ``` ```` | toolbar **{ }** |
| Quote | `> text` at the start of a line | toolbar **"** |
| Spoiler (click to reveal) | `\|\|text\|\|` | toolbar |

Colour names: red, orange, yellow, green, cyan, blue, purple, pink, white, black, gray.

**Two ways to apply a format**

1. **Type the markers** while writing. The *Preview* bubble above the toolbar shows how the message will look as soon as the draft contains formatting.
2. **Select text, then use the toolbar or a shortcut.** The selection gets wrapped in the markers, and the same button/shortcut on the same selection takes them off again. With nothing selected, an empty pair is inserted and the caret lands between the markers. **Tx** clears all formatting from the selection.

**Good to know**

- Formats can be combined and nested: `**bold and _italic_**`, `[c=red]**red bold**[/c]`. Inside `` `code` `` and code blocks nothing else is formatted.
- Put a backslash in front of a marker to show it literally: `\*not italic\*`.
- Inside an unfinished ```` ``` ```` block, **Enter adds a new line** instead of sending, so you can type a whole code block without Ctrl+Enter. Type the closing ```` ``` ```` and Enter sends again.
- The **Aa** button next to the picture button shows or hides the toolbar (remembered per browser). The toolbar also appears when you edit one of your messages.
- The 1000 character limit counts the markers too. If the markers would not fit, the box shakes and nothing is changed.
- Reply quotes and the "Replying to" bar show the plain words, without markers.
- Bold uses font weight 1000 (Nunito Black), so `chat.html` now also loads Nunito weights 400 and 1000.

### Editing and deleting messages

Every message gets an id when it is sent, and the id is saved with the message in the database (`messages.mid`, plus an `edited` flag). Edit and delete use that id.

**Only the author can change a message.** The server checks two things on every `EDIT` and `DELETE` request, and refuses the request if either one fails:

1. **The request must carry the login secret.** When you log in or sign up, your browser sends a private random secret with the password. The server remembers it for that login and never broadcasts it. Tab ids are visible to everyone in live chat, so a tab id alone cannot be used to act as someone else.
2. **The message must belong to the logged-in user.** The server looks up who wrote the message in the database and compares it with the logged-in user. The `UPDATE` and `DELETE` statements repeat this author check in their `WHERE` clause.

The Edit and Delete buttons only appear on your own messages, but that is a convenience. Hiding the buttons is not what protects other people's messages. The server's checks above are.

The server also ignores fake `EDITED` / `DELETED` announcements sent by clients, and the browser ignores any such announcement that was relayed from another client.

**Notes**

- Pictures can be deleted but not edited. Deleting a picture also removes its saved data from the database.
- Messages saved before this feature existed get an id automatically the first time the new server starts (`old1`, `old2`, ...), so their authors can edit or delete them too. The two new columns are added to `chatterbox.db` automatically. Keep a copy of the database file first if you want a backup.
- If you were logged in when the server was updated, log out and back in so your login gets its secret.

### Profiles

Profile text is saved in the `profiles` table and pictures in `profile_images` (both are created automatically the first time the new `app.bzg` starts; existing data is untouched). Text fields travel URL-encoded; the browser shrinks the picture to 160x160 and the backdrop to 600x200 (JPEG) before sending them in small pieces, like chat pictures.

As with edit and delete, anyone logged in may **read** a profile, but every change packet must carry the login secret and the server only writes to the row of the logged-in user. Links are only shown if they are plain `http://` or `https://` addresses, and they open in a new tab.

### Account settings

The pop-up is in `public/chat.html` (`#acctModal`, and `#acctConfirm` for the "Accept these changes?" step), the logic in the "ACCOUNT SETTINGS" section at the end of `public/scripts/chat.js`, the look in the "ACCOUNT SETTINGS" part at the end of `public/style.css`, and the server side in the "ACCOUNT SETTINGS" part of `app.bzg`.

Nothing reaches the server until you press **Accept changes**. Then the browser sends `ACCTF|id||secret|cur|...`, `ACCTF|id||secret|name|...`, `ACCTF|id||secret|pw|...` (empty = unchanged) and `ACCTDO|id||secret`. The server checks, in this order:

1. the packet carries the login secret (same rule as edit, delete and profile changes),
2. the **current password** is right,
3. a new username is 2 to 16 characters, has no `|` or space at either end, and is not taken by somebody else (changing only the capital letters of your own name is fine),
4. a new password is 4 to 100 characters.

Then it updates only the logged-in user's row of `users`. Messages, pictures and the profile belong to the account (user id), so they follow the new name. Every login of that account is renamed on the server, and `NAMECHG||old|new` makes every browser rename the person in the member list, the messages and the typing dots. You stay logged in: the login secret does not change. The passwords are never printed in the server window or the console, and clients cannot fake `ACCTOK`, `ACCTERR` or `NAMECHG`.

### Project structure

```
.
├── app.bzg                 # The whole server (HTTP routes, WebSocket, accounts, history, pictures)
├── start-server.bat        # Windows launcher (checks setup, opens firewall, shows LAN URLs, auto-restarts)
├── package.json            # Project metadata and `npm start` script
├── lib/
│   ├── http.bzg            # Loads the http/socket native library (http/http.dll)
│   ├── http.json           # API description of the http/socket library
│   ├── sqlite.bzg          # Loads the SQLite native library (sqlite/sqlite.dll)
│   ├── http/http.dll
│   └── sqlite/sqlite.dll
├── docs/
│   ├── Schematic_Diagram.jpg   # Architecture diagram used in this README
│   ├── Figma_Design.png        # Screenshot of the Figma UI design file
│   └── *.png                   # Screenshots of the login, sign-up, chat, profile and 404 pages
├── public/                 # Files served to the browser
│   ├── login.html          # Login / sign-up page
│   ├── chat.html           # Chat page
│   ├── 404.html            # Page shown for unknown URLs
│   ├── style.css
│   └── scripts/
│       ├── common.js       # Shared WebSocket and packet helpers
│       ├── format.js       # Text formatting: parser, toolbar and shortcuts
│       ├── login.js
│       └── chat.js
└── database/
    ├── chatterbox.db       # SQLite database (users, channels, messages, pictures)
    └── images/
```

---

## 2. Installation & Setup Guide

> **Lab 3 update:** the server now runs over **HTTPS** (needed for the camera and microphone) and reads its settings from `config.bzg`. Where this guide says `http://localhost:8000` or `http(8000)`, the address and port now come from `baseUrl` in `config.bzg`. **Follow [section 4](#4-google--github-sign-in-and-voice--video-calls-lab-3) to set it up.**

### Requirements

- **Windows** (the bundled libraries are `.dll` files and the launcher is a `.bat` file)
- The **BSL interpreter** (`bonezegei` command)
- The **Socket (HTTP/WebSocket) library** and the **SQLite library**, both bundled in `lib/`
- A modern web browser

### Step 1: Install BSL

1. Obtain the BSL (Bonezegei) interpreter package from your course or instructor materials.
2. Install it and add it to your system **PATH**.
3. Open a new Command Prompt and check that the command is found:

   ```bat
   where bonezegei
   ```

   If it prints a path, BSL is installed correctly. If it says it could not find `bonezegei`, the interpreter is not on your PATH yet.

### Step 2: Get the project

Download or clone the repository, then open a terminal inside the project folder (the one containing `app.bzg`).

```bat
cd path\to\BISCORD
```

### Step 3: Install the socket library (and SQLite)

Both libraries are already included in `lib/`, so there is nothing to download. They are loaded by the server's first lines:

```js
include("lib/http.bzg");     // socket / HTTP + WebSocket library
include("lib/sqlite.bzg");   // SQLite library
var server = http(8000);     // start listening on port 8000
```

Each `.bzg` file loads its native DLL:

| File | Loads |
| --- | --- |
| `lib/http.bzg` | `http/http.dll` (Socket library v1.0.1: GET/POST routes and WebSocket send/receive) |
| `lib/sqlite.bzg` | `sqlite/sqlite.dll` (SQLite database access) |

Make sure the `lib/` folder keeps its structure (`lib/http/http.dll` and `lib/sqlite/sqlite.dll`), because the `.bzg` files refer to these relative paths.

> The `database/` folder must exist next to `app.bzg`. It already contains `chatterbox.db`; the tables are created automatically on startup if they are missing. Uploaded pictures are stored inside the database.

### Step 4: Run the server

**Option A: Windows launcher (recommended)**

Double-click `start-server.bat`, or run it from the terminal:

```bat
start-server.bat
```

The launcher will:

1. Check that `bonezegei` and `app.bzg` are found.
2. Create `database\images` if needed.
3. Check for a Windows Firewall rule for port 8000.
4. Print the addresses other devices can open, for example `http://192.168.1.20:8000`.
5. Start the server and restart it automatically if it ever exits.

> **First run, for LAN access:** right-click `start-server.bat` → **Run as administrator** once. This adds the firewall rule (`BISCORD LAN TCP 8000`) so phones and other laptops can connect. After that you can run it normally.

**Option B: Run the script directly**

```bat
bonezegei app.bzg
```

or, if you have npm available:

```bat
npm start
```

When the server starts correctly, the console prints something like:

```
Database ready: database/chatterbox.db (N user(s), N message(s))
```

If you see `ERROR: database ... is not working`, check that the `database` folder exists.

Keep the console window open while people are chatting. Press **Ctrl+C** to stop the server.

---

## 3. Usage Instructions

Replace `localhost` with the server's LAN IP (for example `192.168.1.20`) when opening the app from another device on the same Wi-Fi.

### Page endpoints

| URL | What you get |
| --- | --- |
| `http://localhost:8000/` | Login / sign-up page |
| `http://localhost:8000/login` | Same login / sign-up page |
| `http://localhost:8000/login.html` | Same login / sign-up page |
| `http://localhost:8000/chat` | Chat page (redirects to the login page if you are not logged in) |
| `http://localhost:8000/chat.html` | Same chat page |
| `http://localhost:8000/anything-else` | 404 page ("404 - Page Not Found") |

### Static asset endpoints

These are loaded automatically by the pages, but you can open them in the browser to check they are being served:

| URL | File |
| --- | --- |
| `http://localhost:8000/style.css` | Stylesheet |
| `http://localhost:8000/scripts/common.js` | Shared WebSocket helpers |
| `http://localhost:8000/scripts/login.js` | Login page script |
| `http://localhost:8000/scripts/chat.js` | Chat page script |

### WebSocket endpoint

The chat page connects to `ws://<host>:8000`. Accounts, history, pictures and live chat all travel over this one connection, so no other ports or REST endpoints are required.

### Walkthrough

1. **Open the app** at `http://localhost:8000/`.
2. **Sign up**: choose a username (2–16 characters) and a password, then submit. Next time, use **Log in**.
3. **Chat**: you land on `#general`. Pick another channel (`#random`, `#help`, `#memes`) from the left sidebar.
4. **Send a message**: type in the box at the bottom and press **Enter** or click **Send** (max 300 characters). Press **Ctrl+Enter** (Cmd+Enter on a Mac) to start a new line; the box grows as you type and the message keeps its line breaks.
5. **Edit or delete a message**: hover over one of your own messages and click the pencil to edit it (Enter saves, Ctrl+Enter adds a line, Esc cancels) or the bin to delete it (you are asked to confirm). Both changes appear instantly for everyone in the channel. Other people's messages have no buttons.
6. **Send a picture**: click the attach button, or drag and drop an image onto the chat. Pictures are resized and compressed automatically.
7. **See who is around**: the members panel on the right shows online users and the total number of registered accounts. A "typing" indicator appears when someone is writing.
8. **Debug**: expand the connection console at the bottom to watch packets going back and forth.
9. **Log out** with the log-out button in the sidebar.

To test live chat, open the app in two different browsers (or one normal and one private window) and log in with two different accounts.

### Troubleshooting

| Problem | Fix |
| --- | --- |
| `"bonezegei" was not found on this PC` | Install BSL and add it to PATH, then open a new terminal. |
| Other devices cannot connect | Run `start-server.bat` as administrator once, and make sure all devices are on the same Wi-Fi. |
| Blank chat or "session ended" message | Make sure the server is running the latest `app.bzg`, then log in again. |
| `ERROR: database ... is not working` | Confirm the `database/` folder exists next to `app.bzg`. |
| "Couldn't edit/delete that message" | Read the reason shown in the chat. If it says to log out and back in, do that. You can only change your own messages. |
| Port 8000 already in use | Close the other program using it, or change the `http(8000)` value in `app.bzg` (and `PORT` in `start-server.bat`). |

---

### Screenshots

Screenshots of the finished app. The **connection console** is the purple `>_` button at the bottom of each page; it expands into a live log of the packets going between the browser and the server.

#### Login page

![Login page with the console closed](docs/indexhtml_Login_console_closed.png)

The login page (`login.html`) with the **Log in** tab selected. The status pill next to the button shows **Connected** once the WebSocket handshake with the server is complete. The collapsed console is the small purple button at the bottom right.

![Login page with the console open](docs/indexhtml_Login_console_open.png)

The same page with the console expanded. It logs the connection steps (`Connecting to ws://localhost:8000 ...` and `Handshake complete. WebSocket ready.`), tagged `[System]`, and can be cleared with the **Clear** button. The console can be dragged to another spot on the screen.

#### Sign-up page

![Sign-up page with the console open](docs/Register_console_open.png)

The **Sign up** tab, where a new user picks a username (2 to 16 characters, the `|` symbol is not allowed) and a password, then types the password again to confirm it. **Create account** registers the user.

#### Chat page

![Main chat page with the console closed](docs/chathtml_Main_chat_console_closed.png)

The main chat page, laid out like Discord. The left sidebar lists the channels (`#general`, `#random`, `#help`, `#memes`) and your user card with the connection status and the log-out button. The middle shows the messages of the current channel: your own messages are blue bubbles on the right, other people's are white bubbles on the left, and a picture can be sent with the image button. An `@mention` is highlighted. The right panel lists the members, with the online ones in green and a `you` tag on your own entry. The message box is at the bottom.

![Main chat page with the console open](docs/chathtml_Main_chat_console_open.png)

The chat page with the console open, showing the raw packets as they travel (`[Client]` for packets the browser sends, `[Server]` for packets the server sends back, `[System]` for notices such as `Username accepted. Joined as Drei.`). This is handy for debugging.

#### Profile card

![User profile card](docs/chathtml_User_profile_open.png)

A profile card, opened by clicking your own user card or a member in the panel. It shows the backdrop picture, profile picture, thought bubble, username, online status, the date the user joined, the **About** text (with a character counter) and up to three links. On your own profile there is also an **Edit Profile** button.

![Editing a profile](docs/chathtml_User_profile_edit.png)

The edit view of your own profile. You can change the backdrop picture and the profile picture (or remove them with the red buttons), write a thought bubble and an **About You** text (up to 240 characters), and add up to three links, each with a name and a URL. **SAVE** applies the changes for everyone, and **Cancel** goes back without saving.

#### 404 page

![404 page](docs/404.png)

The page shown for any unknown URL, for example `http://localhost:8000/this_doesnt_exist`. It matches the look of the rest of the app and has a **Back to BISCORD** button that returns to the login page.

---

## 4. Google / GitHub Sign-in and Voice / Video Calls (Lab 3)

Two features were added to BISCORD, following *Lab 3: OAuth 2.0 & WebRTC with Bonezegei Scripting Language* and the `BSL_OAuth_and_WebRTC` starter:

1. **Sign in with Google or GitHub** (OAuth 2.0) on the login page, next to the normal username / password login.
2. **Voice and video calls** (WebRTC), Discord style: two **voice channels** (*Lounge* and *News Hall*) under the text channels, with a video stage, mic / camera / deafen / leave buttons, a "who is talking" ring, and a call bar that stays in the sidebar while you keep chatting.

### 4.1 Requirements

- **Bonezegei Scripting Language v1.3.4** (check with `bonezegei --version`). Windows: uninstall any older version, then install / update **Bonezegei Scripting Language** from the Microsoft Store. Linux / Codespaces:
  ```bash
  wget https://github.com/bonezegei/Bonezegei_Scripting_Language/raw/refs/heads/main/Release/Latest/Bonezegei-x86.deb
  sudo apt update && sudo apt install -y ./Bonezegei-x86.deb
  ```
- `openssl` (for the local certificate) and a Google and / or GitHub account to make the OAuth apps.
- `lib/http/http.dll` in this project is the HTTP library from the starter repo. It has the OAuth and HTTPS functions (`enableTLS`, `oauthStart`, ...) that the older one lacked.

### 4.2 Setup

**1. Make `config.bzg`** (it holds secrets, so it is in `.gitignore`, **never commit it**):

```bash
cp config.example.bzg config.bzg      # Windows: copy config.example.bzg config.bzg
```

Fill in the four OAuth values (steps 2 and 3). Leave `baseUrl` and the redirect URIs as they are for local use.

**2. Google OAuth** ([console.cloud.google.com](https://console.cloud.google.com/)): create or pick a project, then
*APIs & Services → OAuth consent screen* → **External**, and add every group member as a **Test user**.
Then *Credentials → Create Credentials → OAuth client ID → Web application* and add the Authorized redirect URI `https://localhost/google-callback` (or `<your baseUrl>/google-callback`). Copy the Client ID and Client Secret into `config.bzg`.

**3. GitHub OAuth**: *GitHub → Settings → Developer settings → OAuth Apps → New OAuth App*. Homepage URL `https://localhost`, Authorization callback URL `https://localhost/github-callback`. Copy the Client ID and **Generate a new client secret** into `config.bzg`.

**4. SSL certificate** (only for `https://localhost`):

```bash
mkdir -p cert
openssl req -x509 -newkey rsa:4096 -keyout cert/key.pem -out cert/cert.pem -sha256 -days 365 -nodes -subj "/CN=localhost"
```

The first time you open `https://localhost`, click **Advanced → Proceed to localhost (unsafe)**. On Linux / macOS, port 443 needs `sudo`; or write `https://localhost:8443` as `baseUrl` (and in both redirect URIs and both OAuth apps) to use another port.

**5. Install and run:**

```bash
bzg install
bzg run            # same as: bonezegei app.bzg
```

The terminal prints `Open https://localhost`. Open it, sign in, open a voice channel and press **Join Voice**. For a call, a second person needs to open the same address (see Codespaces below, or use two browser profiles on one PC).

**Codespaces / ngrok / any host that adds HTTPS for you:** set `baseUrl` to the public `https://` address (no slash at the end) and use it for both redirect URIs and in both OAuth apps. You do not need the certificate. The server works this out from `baseUrl`:

| `baseUrl` | What `app.bzg` does |
|---|---|
| `https://localhost` or `https://localhost:<port>` (also `127.0.0.1`) | Serves **HTTPS itself** with `cert/cert.pem` and `cert/key.pem`, on port 443 (or `<port>`) |
| any other `https://...` address | Serves **plain HTTP on port 8000**; forward that port (in Codespaces make port 8000 *Public*, with ngrok run `ngrok http 8000`) |

The browser's address bar must match `baseUrl` exactly, because the server compares the `Origin` header to it.

### 4.3 How Google / GitHub sign-in works

```
login page ──click "Google"──▶ /login/google ──▶ accounts.google.com (you approve)
                                                      │
 /google-callback  ◀──────────── ?code=... ───────────┘
   1. check the state cookie, trade the code for a token, read the profile
   2. find or create the BISCORD account for that Google / GitHub id     (table oauth_accounts)
   3. set the HttpOnly session cookie bsl_session, redirect to /?signedin=1
 login page ──GET /api/me──▶ who the cookie belongs to
 login page ──WebSocket──▶   OAUTHLOGIN|id||secret   (the server saw the cookie when the socket connected)
            ◀──────────────  AUTHOK|id|username|     (exactly like a password login)  ──▶ /chat
```

- **No password is typed or stored.** An account made this way stores the marker `!oauth!<provider>` instead of a password; `doLogin` and the account-settings code refuse such accounts, so the only way in is through the provider.
- Accounts are matched by the provider's own **id**, never by name or e-mail. Signing in with Google as "Robert" when a password user "Robert" exists makes a *new* account (`Robert2`); it never takes over the old one.
- The username comes from the profile (Google first name, or GitHub login), cleaned to letters, digits and `_ . -`, at most 16 characters, and numbered if taken.
- A Google / GitHub profile picture is shown on call tiles and in the voice list (only from Google's or GitHub's own picture hosts, and only if the person hasn't uploaded their own).
- If the browser still holds a sign-in when you visit the login page, it offers **Continue as ... / Not you?** instead of silently logging you in. **Log out** in the chat also clears the cookie (`POST /logout`, accepted only from the page's own `Origin`).
- Errors (cancelled, expired link, provider unreachable, provider not configured) bring you back to the login page with a message.

### 4.4 How the calls work

Audio and video go **directly between browsers** (WebRTC), one connection per pair of people (a *mesh*, so a voice channel holds **at most 8 people**). The server never sees the media. It only keeps track of who is in which voice channel and passes along the connection notes (SDP offers / answers and ICE candidates), because browsers can't find each other without a go-between.

```
 Newcomer                          Server (app.bzg)                       People already there
    │── VCJOIN|id||secret|room|flags ─▶│                                          │
    │◀─ VCOK, then one VCPEER per person already in the channel                   │
    │                                  │── VCJOINED (to everybody) ──────────────▶│
    │── VCSIG ... offer (in pieces) ──▶│── relayed to that person only ──────────▶│
    │◀───────────────────── relayed answer ───────────────────────────────────────│
    │◀══════════════ audio / video straight between the two browsers ═══════════▶│
```

- **The person who joins last sends the offers**, so two people never offer to each other at once.
- Connection notes are cut into 1000-character pieces (`SIG_CHUNK` in `call.js`) so every packet stays small, and put back together on arrival.
- Each connection has one audio and one video slot from the start, so turning a camera or microphone on or off in the middle of a call needs no new negotiation. Turning the camera **off** really stops it (the camera light goes out).
- A ring appears around whoever is talking (Web Audio level meter), a muted / deafened icon shows for others, and **Deafen** silences everyone you hear.
- If the camera or microphone can't be used (no device, permission refused, no HTTPS) you still join, **listen-only**, with a message saying why.
- Closing the tab, logging out, or losing the connection removes you from the call on the server side too.
- Only **STUN** is configured (`ICE_SERVERS` in `call.js`). On some strict networks (symmetric NAT, some school / campus Wi-Fi) two people may fail to connect without a **TURN** server; the status line then says which person couldn't be reached.

New packets (full list at the top of `app.bzg`):

| Packet | Direction | Meaning |
|---|---|---|
| `OAUTHLOGIN\|id\|\|secret` | client → server | Log this tab in as the account of the OAuth cookie |
| `VCLIST` | client → server | Who is in which voice channel? Answered with `VCP` rows and `VCPEND` |
| `VCJOIN\|id\|\|secret\|room\|flags` | client → server | Join a voice channel (`flags`: microphone, camera, deafen as `0`/`1`) |
| `VCLEAVE`, `VCSTATE` | client → server | Leave; change `flags` |
| `VCSIG\|id\|\|secret\|to\|msgId\|i\|n\|chunk` | client → server → one client | One piece of a connection note, for someone in the same channel |
| `VCOK`, `VCPEER`, `VCP`, `VCPEND`, `VCERR` | server → one client | Answers to the above |
| `VCJOINED`, `VCLEFT`, `VCFLAGS` | server → everyone | Who joined, left, or changed `flags` |

Every request that changes something carries the login secret, and the server ignores any `VC...` packet that a client tries to send as if it were the server's, so nobody can speak for another person with just their (public) tab id.

### 4.5 What changed

| File | Change |
|---|---|
| `app.bzg` | Reads `config.bzg`; HTTPS / port chosen from `baseUrl`; OAuth routes (`/login/*`, `/*-callback`, `/api/me`, `POST /logout`); `oauth_accounts` table; `OAUTHLOGIN`; the voice-channel server (`VC*` packets); refuses password login for OAuth accounts |
| `lib/http/http.dll` | Replaced with the starter's build (adds OAuth and TLS) |
| `config.example.bzg` | **New.** Template for `config.bzg` (placeholders only) |
| `.gitignore` | Now also ignores `config.bzg`, `cert/`, `*.pem`, `*.key` |
| `public/login.html`, `scripts/login.js`, `style.css` | Google / GitHub buttons, "Continue as ..." banner, error messages |
| `public/chat.html`, `scripts/chat.js` | Voice channel list, call dock, call stage, a few hooks that call `call.js` |
| `public/scripts/call.js` | **New.** The whole WebRTC client |
| `public/call.css` | **New.** Styles for the voice list, dock, stage, tiles and controls |
| `public/scripts/common.js` | Sign-in and call packets are kept out of the on-screen console (they carry the secret or are very chatty) |

### 4.6 Lab report checklist (fill in before submitting)

- [ ] **Group members and contributions** (everyone needs visible commits)

  | Member | GitHub username | Contribution |
  |---|---|---|
  | _TODO_ | _TODO_ | _TODO_ |

- [ ] **Terminal output**: paste `bonezegei --version` (v1.3.4), `bzg install`, and `bzg run` starting the server (`Open https://localhost`).
- [ ] **Screenshots**: login page, successful Google sign-in, successful GitHub sign-in, and a call with **all members** connected, with chat messages.
- [ ] **Demo video** (Google Drive / YouTube unlisted / OneDrive, "Anyone with the link"): server running, both sign-in flows, every member in the same voice channel with camera and microphone toggles and chat.
- [ ] **Secrets**: `git status` must not list `config.bzg` or `cert/`, and they must never have been committed (even once, even if deleted later).
- [ ] If the repository is private, add `jofelbatutay` as a collaborator.
- [ ] Submit the repository link and the video link on MOLE.

### 4.7 Troubleshooting

| Problem | Fix |
|---|---|
| `Undefined variable googleClientId` (or similar) at start | `config.bzg` is missing: copy `config.example.bzg` to `config.bzg` |
| `TLS setup failed` | Make the certificate (4.2 step 4); check `certificatePath` / `privateKeyPath` |
| Browser shows a certificate warning | Normal for the self-signed local certificate: Advanced → Proceed |
| Can't start on port 443 | Linux / macOS need `sudo`, or use `https://localhost:8443` in `baseUrl` and both redirect URIs |
| Google: `redirect_uri_mismatch` | The redirect URI in Google Cloud must equal `googleRedirectUri` character for character |
| Google: `access_denied` / app not verified | Add the account as a **Test user** on the OAuth consent screen |
| "Google / GitHub sign-in isn't set up" on the login page | The values in `config.bzg` are still the placeholders |
| "Your Google / GitHub sign-in has expired" right after signing in | `baseUrl` doesn't match the address bar (the terminal prints the two values); fix it and sign in again |
| The camera / microphone buttons do nothing or "needs https" | Open the page through `https://` (or `localhost`), and allow the permission in the browser |
| Two people can't hear / see each other | Check the status line under the call; a TURN server may be needed on that network (see 4.4) |
| "That account is already online" | BISCORD allows one tab per account; log out of the other tab |

### 4.8 Limitations

- A channel is a mesh of direct connections, so it is meant for small groups (up to 8). There is no screen sharing and no choice of microphone / camera device yet.
- Accounts made with Google / GitHub can't change their name or password in account settings (they have no password). They keep working only while the provider still approves the sign-in.
- OAuth sign-ins are kept in the server's memory for an hour, so they are forgotten when the server restarts.

## Expected Terminal Output

![Expected Terminal Output](docs/Terminal_Output.png)

---

## Notes & Limitations

- This is a personal / learning project: **passwords are stored as plain text** and there is no real security. Do not reuse a real password.
- Edited messages keep their original time and show "(edited)". There is no edit history.
- Messages are limited to 1000 characters; pictures are compressed to roughly 530 KB before sending.
- The channel list is defined in `app.bzg` (`CHANNELS`) and must be kept in sync with the client.

## License

MIT