// The e2e's mailbox (2026-12-12-09, Task 8; E16): a mail server that takes every message and keeps it, for the sign-in code of
// the first owner. It runs inside the server's container, so `smtp://127.0.0.1:2525` is its loopback and nothing outside the
// container reaches it. No TLS and no login: the server's mailer asks for neither on a loopback address. Each message is
// written whole to /tmp/e2e-mailbox/<number>.eml, which the e2e reads with `docker compose exec`.
const net = require("node:net");
const fs = require("node:fs");

const FOLDER = "/tmp/e2e-mailbox";
fs.mkdirSync(FOLDER, { recursive: true });
let number = fs.readdirSync(FOLDER).length;

net
  .createServer((socket) => {
    let data = "";
    let body = null;
    const say = (line) => socket.write(`${line}\r\n`);
    say("220 e2e mailbox");
    socket.on("data", (chunk) => {
      data += chunk.toString("latin1");
      for (;;) {
        if (body !== null) {
          const end = data.indexOf("\r\n.\r\n");
          if (end < 0) {
            body = data;
            return;
          }
          number += 1;
          fs.writeFileSync(`${FOLDER}/${String(number).padStart(4, "0")}.eml`, data.slice(0, end), "latin1");
          data = data.slice(end + 5);
          body = null;
          say("250 stored");
          continue;
        }
        const at = data.indexOf("\r\n");
        if (at < 0) return;
        const line = data.slice(0, at);
        data = data.slice(at + 2);
        const command = line.slice(0, 4).toUpperCase();
        if (command === "EHLO" || command === "HELO") say("250 e2e mailbox");
        else if (command === "MAIL" || command === "RCPT" || command === "RSET" || command === "NOOP") say("250 ok");
        else if (command === "DATA") {
          body = "";
          say("354 end with a dot");
        } else if (command === "QUIT") {
          say("221 bye");
          socket.end();
          return;
        } else say("502 not here");
      }
    });
    socket.on("error", () => {});
  })
  .listen(2525, "127.0.0.1");
