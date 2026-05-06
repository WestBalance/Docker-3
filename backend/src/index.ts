import express, { Request, Response } from "express";
import cors from "cors";
import dotenv from "dotenv";
import pkg from "pg";
import multer from "multer";
import path from "path";
import fs from "fs";
import nodemailer from "nodemailer";
import { ImapFlow } from "imapflow";
import POP3Client from "poplib";
import { simpleParser } from "mailparser";
import http from "http";
import { Server } from "socket.io";

const { Pool } = pkg;
dotenv.config();

const app = express();

const FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:3001";
const PORT = Number(process.env.PORT || 4000);

app.use(cors({
    origin: FRONTEND_URL,
    methods: ["GET", "POST", "PUT", "DELETE"],
}));

app.use(express.json());

const server = http.createServer(app);

const io = new Server(server, {
    cors: {
        origin: FRONTEND_URL,
        methods: ["GET", "POST", "PUT", "DELETE"],
    },
});

io.on("connection", (socket) => {
    console.log("WebSocket connected:", socket.id);

    socket.emit("server-message", {
        message: "WebSocket соединение установлено",
    });

    socket.on("disconnect", () => {
        console.log("WebSocket disconnected:", socket.id);
    });
});

const uploadDir = path.join(process.cwd(), "uploads");

if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir);
}

const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    filename: (_req, file, cb) => cb(null, `${Date.now()}-${file.originalname}`),
});

const upload = multer({ storage });

const pool = new Pool({
    user: process.env.DB_USER,
    host: process.env.DB_HOST,
    database: process.env.DB_NAME,
    password: process.env.DB_PASSWORD,
    port: Number(process.env.DB_PORT),
});

const smtpTransport = nodemailer.createTransport({
    host: process.env.MAIL_SMTP_HOST,
    port: Number(process.env.MAIL_SMTP_PORT),
    secure: process.env.MAIL_SMTP_SECURE === "true",
    auth: {
        user: process.env.MAIL_USER,
        pass: process.env.MAIL_PASSWORD,
    },
});

app.use("/uploads", express.static(uploadDir));

type MailListItem = {
    id: string;
    subject: string;
    from: string;
    to: string;
    date: string | null;
};

type MailDetails = MailListItem & {
    text: string;
    html: string;
};

function formatAddressList(list: any[] | undefined): string {
    if (!list || !Array.isArray(list)) return "";

    return list
        .map((x) => x?.address || x?.name || "")
        .filter(Boolean)
        .join(", ");
}

function formatParsedAddress(value: any): string {
    if (!value) return "";

    if (Array.isArray(value)) {
        return value
            .map((item) => item?.text || item?.address || "")
            .filter(Boolean)
            .join(", ");
    }

    if (typeof value === "object") {
        if ("text" in value && value.text) {
            return String(value.text);
        }

        if ("value" in value && Array.isArray(value.value)) {
            return value.value
                .map((item: any) => item?.address || item?.name || "")
                .filter(Boolean)
                .join(", ");
        }
    }

    return "";
}

function safeHtml(html: unknown): string {
    return typeof html === "string" ? html : "";
}

async function getLastFiveImapEmails(): Promise<MailListItem[]> {
    const client = new ImapFlow({
        host: process.env.MAIL_IMAP_HOST!,
        port: Number(process.env.MAIL_IMAP_PORT),
        secure: process.env.MAIL_IMAP_SECURE === "true",
        auth: {
            user: process.env.MAIL_USER!,
            pass: process.env.MAIL_PASSWORD!,
        },
    });

    await client.connect();

    try {
        await client.mailboxOpen("INBOX");
        const lock = await client.getMailboxLock("INBOX");

        try {
            const total = client.mailbox ? client.mailbox.exists : 0;

            if (total === 0) {
                return [];
            }

            const start = Math.max(1, total - 4);
            const range = `${start}:${total}`;

            const emails: MailListItem[] = [];

            for await (const msg of client.fetch(range, {
                uid: true,
                envelope: true,
            })) {
                emails.push({
                    id: String(msg.uid),
                    subject: msg.envelope?.subject || "(no subject)",
                    from: formatAddressList(msg.envelope?.from as any[]),
                    to: formatAddressList(msg.envelope?.to as any[]),
                    date: msg.envelope?.date
                        ? new Date(msg.envelope.date).toISOString()
                        : null,
                });
            }

            return emails.reverse();
        } finally {
            lock.release();
        }
    } finally {
        await client.logout();
    }
}

async function getImapEmailByUid(uid: number): Promise<MailDetails | null> {
    const client = new ImapFlow({
        host: process.env.MAIL_IMAP_HOST!,
        port: Number(process.env.MAIL_IMAP_PORT),
        secure: process.env.MAIL_IMAP_SECURE === "true",
        auth: {
            user: process.env.MAIL_USER!,
            pass: process.env.MAIL_PASSWORD!,
        },
    });

    await client.connect();

    try {
        await client.mailboxOpen("INBOX");

        const msg = await client.fetchOne(
            uid,
            {
                uid: true,
                envelope: true,
                source: true,
            },
            { uid: true }
        );

        if (!msg || !msg.source) {
            return null;
        }

        const parsed = await simpleParser(msg.source as Buffer);

        return {
            id: String(msg.uid),
            subject: msg.envelope?.subject || "(no subject)",
            from: formatAddressList(msg.envelope?.from as any[]),
            to: formatAddressList(msg.envelope?.to as any[]),
            date: msg.envelope?.date
                ? new Date(msg.envelope.date).toISOString()
                : null,
            text: parsed.text || "",
            html: safeHtml(parsed.html),
        };
    } finally {
        await client.logout();
    }
}

function getPop3Client(): any {
    return new (POP3Client as any)(
        Number(process.env.MAIL_POP3_PORT),
        process.env.MAIL_POP3_HOST,
        {
            tlserrs: false,
            enabletls: process.env.MAIL_POP3_TLS === "true",
            debug: false,
        }
    );
}

function normalizePop3MessageData(data: any): string {
    if (!data) return "";

    if (typeof data === "string") {
        return data;
    }

    if (Array.isArray(data)) {
        return data.map((x) => String(x)).join("\n");
    }

    return String(data);
}

function pop3Login(client: any): Promise<void> {
    return new Promise((resolve, reject) => {
        client.once("error", (err: any) => reject(err));

        client.once("connect", () => {
            console.log("POP3 connected");
            client.login(process.env.MAIL_USER, process.env.MAIL_PASSWORD);
        });

        client.once("login", (status: boolean, rawdata: any) => {
            if (status) {
                resolve();
            } else {
                reject(new Error(`POP3 login failed: ${rawdata}`));
            }
        });
    });
}

function pop3List(client: any): Promise<Array<{ number: number; size: number }>> {
    return new Promise((resolve, reject) => {
        client.once("error", (err: any) => reject(err));

        client.once(
            "list",
            (
                status: boolean,
                msgcount: number,
                _msgnumber: number | undefined,
                _data: any,
                rawdata: any
            ) => {
                if (!status) {
                    reject(new Error("POP3 LIST failed"));
                    return;
                }

                if (!msgcount || msgcount === 0) {
                    resolve([]);
                    return;
                }

                const items: Array<{ number: number; size: number }> = [];

                const lines = String(rawdata || "")
                    .split(/\r?\n/)
                    .map((line) => line.trim())
                    .filter(Boolean);

                for (const line of lines) {
                    const parts = line.split(/\s+/);
                    const number = Number(parts[0]);
                    const size = Number(parts[1]);

                    if (!Number.isNaN(number)) {
                        items.push({
                            number,
                            size: Number.isNaN(size) ? 0 : size,
                        });
                    }
                }

                resolve(items);
            }
        );

        client.list();
    });
}

function pop3Retr(client: any, msgNumber: number): Promise<string> {
    return new Promise((resolve, reject) => {
        client.once("error", (err: any) => reject(err));

        client.once("retr", (status: boolean, _msgnumber: number, data: any) => {
            if (!status) {
                reject(new Error(`POP3 RETR failed for message ${msgNumber}`));
                return;
            }

            resolve(normalizePop3MessageData(data));
        });

        client.retr(msgNumber);
    });
}

function pop3Quit(client: any): Promise<void> {
    return new Promise((resolve) => {
        client.once("quit", () => resolve());
        client.quit();
    });
}

async function getLastFivePop3Emails(): Promise<MailListItem[]> {
    const client = getPop3Client();

    await pop3Login(client);

    try {
        const items = await pop3List(client);
        const lastFive = items.slice(-5).reverse();
        const result: MailListItem[] = [];

        for (const item of lastFive) {
            const raw = await pop3Retr(client, item.number);
            const parsed = await simpleParser(raw);

            result.push({
                id: String(item.number),
                subject: parsed.subject || "(no subject)",
                from: formatParsedAddress(parsed.from),
                to: formatParsedAddress(parsed.to),
                date: parsed.date ? parsed.date.toISOString() : null,
            });
        }

        return result;
    } finally {
        await pop3Quit(client);
    }
}

async function getPop3EmailByNumber(msgNumber: number): Promise<MailDetails> {
    const client = getPop3Client();

    await pop3Login(client);

    try {
        const raw = await pop3Retr(client, msgNumber);
        const parsed = await simpleParser(raw);

        return {
            id: String(msgNumber),
            subject: parsed.subject || "(no subject)",
            from: formatParsedAddress(parsed.from),
            to: formatParsedAddress(parsed.to),
            date: parsed.date ? parsed.date.toISOString() : null,
            text: parsed.text || "",
            html: safeHtml(parsed.html),
        };
    } finally {
        await pop3Quit(client);
    }
}

app.get("/", (_req: Request, res: Response) => {
    res.json({
        message: "Backend is running",
        websocket: "Socket.IO enabled",
    });
});

app.get("/images", async (_req: Request, res: Response) => {
    try {
        const result = await pool.query("SELECT * FROM images ORDER BY id DESC");
        res.json(result.rows);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Database error" });
    }
});

app.post("/images", upload.single("file"), async (req: Request, res: Response) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: "No file uploaded" });
        }

        const title = req.body.title || "Untitled";
        const url = `/uploads/${req.file.filename}`;

        const result = await pool.query(
            "INSERT INTO images(title, url) VALUES($1, $2) RETURNING *",
            [title, url]
        );

        const createdImage = result.rows[0];

        io.emit("image-created", {
            message: "Новое изображение загружено",
            image: createdImage,
        });

        res.json(createdImage);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Upload error" });
    }
});

app.put("/images/:id", async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const { title } = req.body;

        if (!title) {
            return res.status(400).json({ error: "Title is required" });
        }

        const result = await pool.query(
            "UPDATE images SET title=$1 WHERE id=$2 RETURNING *",
            [title, id]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({ error: "Image not found" });
        }

        const updatedImage = result.rows[0];

        io.emit("image-updated", {
            message: "Название изображения обновлено",
            image: updatedImage,
        });

        res.json(updatedImage);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Update error" });
    }
});

app.delete("/images/:id", async (req: Request, res: Response) => {
    try {
        const { id } = req.params;

        const result = await pool.query(
            "DELETE FROM images WHERE id=$1 RETURNING *",
            [id]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({ error: "Image not found" });
        }

        const deletedImage = result.rows[0];

        io.emit("image-deleted", {
            message: "Изображение удалено",
            image: deletedImage,
        });

        res.json({
            message: "Deleted",
            image: deletedImage,
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Delete error" });
    }
});

app.post("/send-email", async (req: Request, res: Response) => {
    try {
        const { to, subject, text } = req.body;

        if (!to || !subject || !text) {
            return res.status(400).json({
                error: "to, subject, text are required",
            });
        }

        const info = await smtpTransport.sendMail({
            from: process.env.MAIL_FROM,
            to,
            subject,
            text,
        });

        io.emit("email-sent", {
            message: "Письмо отправлено",
            to,
            subject,
            messageId: info.messageId,
        });

        res.json({
            message: "Email sent",
            messageId: info.messageId,
        });
    } catch (error) {
        console.error("SMTP error:", error);
        res.status(500).json({ error: "Email sending failed" });
    }
});

app.get("/emails", async (req: Request, res: Response) => {
    try {
        const protocol = String(req.query.protocol || "imap").toLowerCase();

        if (protocol === "pop3") {
            const emails = await getLastFivePop3Emails();

            io.emit("emails-checked", {
                message: "Почта проверена через POP3",
                protocol: "pop3",
                count: emails.length,
            });

            return res.json(emails);
        }

        const emails = await getLastFiveImapEmails();

        io.emit("emails-checked", {
            message: "Почта проверена через IMAP",
            protocol: "imap",
            count: emails.length,
        });

        return res.json(emails);
    } catch (error) {
        console.error("Read emails error:", error);
        return res.status(500).json({ error: "Failed to read emails" });
    }
});

app.get("/emails/:id", async (req: Request, res: Response) => {
    try {
        const protocol = String(req.query.protocol || "imap").toLowerCase();
        const id = Number(req.params.id);

        if (Number.isNaN(id)) {
            return res.status(400).json({ error: "Invalid message id" });
        }

        if (protocol === "pop3") {
            const email = await getPop3EmailByNumber(id);
            return res.json(email);
        }

        const email = await getImapEmailByUid(id);

        if (!email) {
            return res.status(404).json({ error: "Email not found" });
        }

        return res.json(email);
    } catch (error) {
        console.error("Read email error:", error);
        return res.status(500).json({ error: "Failed to read email" });
    }
});

server.listen(PORT, "0.0.0.0", () => {
    console.log(`Backend running on port ${PORT}`);
});