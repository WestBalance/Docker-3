import express, { Request, Response } from "express";
import cors from "cors";
import dotenv from "dotenv";
import pkg from "pg";
import multer from "multer";
import path from "path";
import fs from "fs";

const { Pool } = pkg;
dotenv.config();

const app = express();
app.use(cors({
  origin: "http://localhost:3001", // фронтенд
  methods: ["GET","POST","PUT","DELETE"]
}));
app.use(express.json());

// Папка для сохранения изображений
const uploadDir = path.join(process.cwd(), "uploads");
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);

// Multer для обработки файлов
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => cb(null, `${Date.now()}-${file.originalname}`)
});
const upload = multer({ storage });

// Подключение к PostgreSQL
const pool = new Pool({
  user: process.env.DB_USER,
  host: process.env.DB_HOST,
  database: process.env.DB_NAME,
  password: process.env.DB_PASSWORD,
  port: Number(process.env.DB_PORT),
});

app.use("/uploads", express.static(uploadDir)); // доступ к изображениям

// GET /images - получить все
app.get("/images", async (_req: Request, res: Response) => {
  const result = await pool.query("SELECT * FROM images");
  res.json(result.rows);
});

// POST /images - загрузка
app.post("/images", upload.single("file"), async (req: Request, res: Response) => {
  if (!req.file) return res.status(400).json({ error: "No file uploaded" });

  const title = req.body.title || "Untitled";
  const url = `/uploads/${req.file.filename}`;

  const result = await pool.query(
    "INSERT INTO images(title, url) VALUES($1, $2) RETURNING *",
    [title, url]
  );

  res.json(result.rows[0]);
});

// PUT /images/:id - обновление title
app.put("/images/:id", async (req: Request, res: Response) => {
  const { id } = req.params;
  const { title } = req.body;
  if (!title) return res.status(400).json({ error: "Title is required" });

  const result = await pool.query(
    "UPDATE images SET title=$1 WHERE id=$2 RETURNING *",
    [title, id]
  );
  if (result.rowCount === 0) return res.status(404).json({ error: "Image not found" });
  res.json(result.rows[0]);
});

// DELETE /images/:id - удаление
app.delete("/images/:id", async (req: Request, res: Response) => {
  const { id } = req.params;
  const result = await pool.query("DELETE FROM images WHERE id=$1 RETURNING *", [id]);
  if (result.rowCount === 0) return res.status(404).json({ error: "Image not found" });
  res.json({ message: "Deleted", image: result.rows[0] });
});

app.listen(4000, () => console.log("Backend running on port 4000"));