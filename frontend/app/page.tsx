"use client";

import { useEffect, useState } from "react";
import axios from "axios";
import { io, Socket } from "socket.io-client";

interface Image {
    id: number;
    title: string;
    url: string;
}

interface MailItem {
    id: string;
    subject: string;
    from: string;
    to: string;
    date: string | null;
}

interface MailDetails extends MailItem {
    text: string;
    html: string;
}

export default function Home() {
    const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
    const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:4000";

    const [images, setImages] = useState<Image[]>([]);
    const [title, setTitle] = useState("");
    const [file, setFile] = useState<File | null>(null);
    const [newTitles, setNewTitles] = useState<Record<number, string>>({});

    const [emailTo, setEmailTo] = useState("test@local.dev");
    const [emailSubject, setEmailSubject] = useState("");
    const [emailText, setEmailText] = useState("");

    const [protocol, setProtocol] = useState<"imap" | "pop3">("imap");
    const [emails, setEmails] = useState<MailItem[]>([]);
    const [selectedEmail, setSelectedEmail] = useState<MailDetails | null>(null);

    const [galleryMessage, setGalleryMessage] = useState("");
    const [mailMessage, setMailMessage] = useState("");
    const [socketMessage, setSocketMessage] = useState("");

    const [isSending, setIsSending] = useState(false);
    const [isCheckingMail, setIsCheckingMail] = useState(false);

    useEffect(() => {
        fetchImages();
    }, []);

    useEffect(() => {
        const socket: Socket = io(SOCKET_URL, {
            transports: ["websocket", "polling"],
        });

        socket.on("connect", () => {
            setSocketMessage("WebSocket подключен");
        });

        socket.on("server-message", (data) => {
            setSocketMessage(data.message);
        });

        socket.on("image-created", (data) => {
            setGalleryMessage(data.message);
            fetchImages();
        });

        socket.on("image-updated", (data) => {
            setGalleryMessage(data.message);
            fetchImages();
        });

        socket.on("image-deleted", (data) => {
            setGalleryMessage(data.message);
            fetchImages();
        });

        socket.on("email-sent", (data) => {
            setMailMessage(`${data.message}: ${data.subject}`);
        });

        socket.on("emails-checked", (data) => {
            setMailMessage(`${data.message}. Количество писем: ${data.count}`);
        });

        socket.on("disconnect", () => {
            setSocketMessage("WebSocket отключен");
        });

        socket.on("connect_error", () => {
            setSocketMessage("Ошибка подключения WebSocket");
        });

        return () => {
            socket.disconnect();
        };
    }, [SOCKET_URL]);

    const fetchImages = async () => {
        try {
            const res = await axios.get<Image[]>(`${API_URL}/images`);
            setImages(res.data);
        } catch (err) {
            console.error("Fetch error", err);
            setGalleryMessage("Ошибка загрузки изображений");
        }
    };

    const addImage = async () => {
        try {
            if (!file) {
                setGalleryMessage("Выбери файл для загрузки");
                return;
            }

            const formData = new FormData();
            formData.append("file", file);
            formData.append("title", title);

            await axios.post(`${API_URL}/images`, formData, {
                headers: {
                    "Content-Type": "multipart/form-data",
                },
            });

            setTitle("");
            setFile(null);
            setGalleryMessage("Изображение загружено");
        } catch (error) {
            console.error("Upload error", error);
            setGalleryMessage("Ошибка загрузки изображения");
        }
    };

    const setNewTitleValue = (id: number, value: string) => {
        setNewTitles((prev) => ({
            ...prev,
            [id]: value,
        }));
    };

    const updateImage = async (id: number) => {
        try {
            const updatedTitle = newTitles[id];

            if (!updatedTitle) {
                setGalleryMessage("Введи новый title");
                return;
            }

            await axios.put(`${API_URL}/images/${id}`, {
                title: updatedTitle,
            });

            setGalleryMessage("Название обновлено");
        } catch (error) {
            console.error("Update error", error);
            setGalleryMessage("Ошибка обновления");
        }
    };

    const deleteImage = async (id: number) => {
        try {
            await axios.delete(`${API_URL}/images/${id}`);
            setGalleryMessage("Изображение удалено");
        } catch (error) {
            console.error("Delete error", error);
            setGalleryMessage("Ошибка удаления");
        }
    };

    const sendEmail = async () => {
        try {
            if (!emailTo || !emailSubject || !emailText) {
                setMailMessage("Заполни поля: кому, тема и текст");
                return;
            }

            setIsSending(true);

            await axios.post(`${API_URL}/send-email`, {
                to: emailTo,
                subject: emailSubject,
                text: emailText,
            });

            setMailMessage("Письмо отправлено");
            setEmailSubject("");
            setEmailText("");
        } catch (error) {
            console.error("Send email error", error);
            setMailMessage("Ошибка отправки письма");
        } finally {
            setIsSending(false);
        }
    };

    const checkMail = async () => {
        try {
            setIsCheckingMail(true);

            const res = await axios.get<MailItem[]>(`${API_URL}/emails`, {
                params: {
                    protocol,
                },
            });

            setEmails(res.data);
            setSelectedEmail(null);
            setMailMessage(`Загружены последние 5 писем по ${protocol.toUpperCase()}`);
        } catch (error) {
            console.error("Check mail error", error);
            setMailMessage("Ошибка проверки почты");
        } finally {
            setIsCheckingMail(false);
        }
    };

    const openEmail = async (id: string) => {
        try {
            const res = await axios.get<MailDetails>(`${API_URL}/emails/${id}`, {
                params: {
                    protocol,
                },
            });

            setSelectedEmail(res.data);
            setMailMessage("Письмо открыто");
        } catch (error) {
            console.error("Open email error", error);
            setMailMessage("Ошибка чтения письма");
        }
    };

    return (
        <div
            className="container"
            style={{
                padding: "20px",
                fontFamily: "Arial, sans-serif",
            }}
        >
            <h1>Gallery</h1>

            <div
                style={{
                    padding: "10px",
                    border: "1px solid #ccc",
                    borderRadius: "8px",
                    marginBottom: "20px",
                }}
            >
                <strong>Статус WebSocket:</strong> {socketMessage || "Нет подключения"}
            </div>

            <div
                className="form"
                style={{
                    marginBottom: "20px",
                }}
            >
                <input
                    type="text"
                    placeholder="Title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    style={{
                        marginRight: "8px",
                        padding: "8px",
                    }}
                />

                <input
                    type="file"
                    onChange={(e) => setFile(e.target.files ? e.target.files[0] : null)}
                    style={{
                        marginRight: "8px",
                    }}
                />

                <button
                    onClick={addImage}
                    style={{
                        padding: "8px 12px",
                        cursor: "pointer",
                    }}
                >
                    Upload Image
                </button>
            </div>

            {galleryMessage && (
                <p style={{ marginBottom: "20px" }}>
                    {galleryMessage}
                </p>
            )}

            <div
                className="gallery"
                style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: "16px",
                    marginBottom: "40px",
                }}
            >
                {images.map((img) => (
                    <div
                        key={img.id}
                        className="card"
                        style={{
                            border: "1px solid #ccc",
                            borderRadius: "8px",
                            padding: "12px",
                            width: "240px",
                        }}
                    >
                        <img
                            src={`${API_URL}${img.url}`}
                            alt={img.title}
                            style={{
                                width: "100%",
                                height: "160px",
                                objectFit: "cover",
                                borderRadius: "6px",
                            }}
                        />

                        <h2
                            style={{
                                fontSize: "18px",
                                marginTop: "10px",
                            }}
                        >
                            {img.title}
                        </h2>

                        <input
                            type="text"
                            placeholder="New title"
                            value={newTitles[img.id] || ""}
                            onChange={(e) => setNewTitleValue(img.id, e.target.value)}
                            style={{
                                width: "100%",
                                padding: "8px",
                                marginTop: "8px",
                            }}
                        />

                        <div
                            className="buttons"
                            style={{
                                marginTop: "10px",
                                display: "flex",
                                gap: "8px",
                            }}
                        >
                            <button
                                onClick={() => updateImage(img.id)}
                                style={{
                                    padding: "8px 10px",
                                    cursor: "pointer",
                                }}
                            >
                                Update
                            </button>

                            <button
                                onClick={() => deleteImage(img.id)}
                                style={{
                                    padding: "8px 10px",
                                    cursor: "pointer",
                                }}
                            >
                                Delete
                            </button>
                        </div>
                    </div>
                ))}
            </div>

            <hr style={{ margin: "30px 0" }} />

            <h2>Почта</h2>

            <div
                style={{
                    border: "1px solid #ccc",
                    borderRadius: "8px",
                    padding: "16px",
                    marginTop: "20px",
                    marginBottom: "20px",
                }}
            >
                <h3>Отправить письмо</h3>

                <div
                    style={{
                        display: "grid",
                        gap: "10px",
                        maxWidth: "600px",
                    }}
                >
                    <input
                        type="email"
                        placeholder="Кому"
                        value={emailTo}
                        onChange={(e) => setEmailTo(e.target.value)}
                        style={{
                            padding: "8px",
                        }}
                    />

                    <input
                        type="text"
                        placeholder="Тема"
                        value={emailSubject}
                        onChange={(e) => setEmailSubject(e.target.value)}
                        style={{
                            padding: "8px",
                        }}
                    />

                    <textarea
                        placeholder="Текст письма"
                        value={emailText}
                        onChange={(e) => setEmailText(e.target.value)}
                        rows={5}
                        style={{
                            padding: "8px",
                            resize: "vertical",
                        }}
                    />

                    <div>
                        <button
                            onClick={sendEmail}
                            disabled={isSending}
                            style={{
                                padding: "10px 14px",
                                cursor: "pointer",
                            }}
                        >
                            {isSending ? "Отправка..." : "Отправить письмо"}
                        </button>
                    </div>
                </div>
            </div>

            <div
                style={{
                    border: "1px solid #ccc",
                    borderRadius: "8px",
                    padding: "16px",
                    marginBottom: "20px",
                }}
            >
                <h3>Проверить почту</h3>

                <div style={{ marginBottom: "12px" }}>
                    <label style={{ marginRight: "16px" }}>
                        <input
                            type="radio"
                            name="protocol"
                            checked={protocol === "imap"}
                            onChange={() => setProtocol("imap")}
                            style={{ marginRight: "6px" }}
                        />
                        IMAP
                    </label>

                    <label>
                        <input
                            type="radio"
                            name="protocol"
                            checked={protocol === "pop3"}
                            onChange={() => setProtocol("pop3")}
                            style={{ marginRight: "6px" }}
                        />
                        POP3
                    </label>
                </div>

                <button
                    onClick={checkMail}
                    disabled={isCheckingMail}
                    style={{
                        padding: "10px 14px",
                        cursor: "pointer",
                    }}
                >
                    {isCheckingMail ? "Проверка..." : "Проверить почту"}
                </button>
            </div>

            {mailMessage && (
                <p style={{ marginBottom: "20px" }}>
                    {mailMessage}
                </p>
            )}

            <div
                style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: "20px",
                    alignItems: "start",
                }}
            >
                <div
                    style={{
                        border: "1px solid #ccc",
                        borderRadius: "8px",
                        padding: "16px",
                    }}
                >
                    <h3>Последние 5 писем</h3>

                    {emails.length === 0 ? (
                        <p>Писем пока нет</p>
                    ) : (
                        emails.map((mail) => (
                            <div
                                key={mail.id}
                                style={{
                                    borderBottom: "1px solid #ddd",
                                    padding: "12px 0",
                                }}
                            >
                                <div>
                                    <strong>{mail.subject}</strong>
                                </div>
                                <div>От: {mail.from || "-"}</div>
                                <div>Кому: {mail.to || "-"}</div>
                                <div>
                                    Дата:{" "}
                                    {mail.date
                                        ? new Date(mail.date).toLocaleString()
                                        : "-"}
                                </div>

                                <button
                                    onClick={() => openEmail(mail.id)}
                                    style={{
                                        marginTop: "8px",
                                        padding: "8px 12px",
                                        cursor: "pointer",
                                    }}
                                >
                                    Открыть
                                </button>
                            </div>
                        ))
                    )}
                </div>

                <div
                    style={{
                        border: "1px solid #ccc",
                        borderRadius: "8px",
                        padding: "16px",
                    }}
                >
                    <h3>Содержимое письма</h3>

                    {!selectedEmail ? (
                        <p>Выбери письмо из списка слева</p>
                    ) : (
                        <div>
                            <p>
                                <strong>Тема:</strong> {selectedEmail.subject}
                            </p>
                            <p>
                                <strong>От:</strong> {selectedEmail.from || "-"}
                            </p>
                            <p>
                                <strong>Кому:</strong> {selectedEmail.to || "-"}
                            </p>
                            <p>
                                <strong>Дата:</strong>{" "}
                                {selectedEmail.date
                                    ? new Date(selectedEmail.date).toLocaleString()
                                    : "-"}
                            </p>

                            <hr style={{ margin: "16px 0" }} />

                            {selectedEmail.html ? (
                                <div
                                    dangerouslySetInnerHTML={{
                                        __html: selectedEmail.html,
                                    }}
                                />
                            ) : (
                                <pre
                                    style={{
                                        whiteSpace: "pre-wrap",
                                        fontFamily: "inherit",
                                    }}
                                >
                                    {selectedEmail.text}
                                </pre>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}