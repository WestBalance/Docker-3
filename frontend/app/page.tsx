"use client";

import { useState, useEffect } from "react";
import axios from "axios";

interface Image {
  id: number;
  title: string;
  url: string;
}

export default function Home() {
  const [images, setImages] = useState<Image[]>([]);
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [newTitles, setNewTitles] = useState<Record<number, string>>({});

  const API_URL = "http://localhost:4000"; // или твой backend контейнер

  useEffect(() => {
    fetchImages();
  }, []);

  const fetchImages = async () => {
    try {
      const res = await axios.get<Image[]>(`${API_URL}/images`);
      setImages(res.data);
    } catch (err) {
      console.error("Fetch error", err);
    }
  };

  const addImage = async () => {
    if (!file) return;
    const formData = new FormData();
    formData.append("file", file);
    formData.append("title", title);

    await axios.post(`${API_URL}/images`, formData, {
      headers: { "Content-Type": "multipart/form-data" }
    });

    setTitle("");
    setFile(null);
    fetchImages();
  };

  const setNewTitleValue = (id: number, title: string) => {
    setNewTitles(prev => ({ ...prev, [id]: title }));
  };

  const updateImage = async (id: number) => {
    const title = newTitles[id];
    if (!title) return;
    await axios.put(`${API_URL}/images/${id}`, { title });
    fetchImages();
  };

  const deleteImage = async (id: number) => {
    await axios.delete(`${API_URL}/images/${id}`);
    fetchImages();
  };

  return (
    <div className="container">
      <h1>Gallery</h1>

      <div className="form">
        <input
          type="text"
          placeholder="Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <input
          type="file"
          onChange={(e) => setFile(e.target.files ? e.target.files[0] : null)}
        />
        <button onClick={addImage}>Upload Image</button>
      </div>

      <div className="gallery">
        {images.map((img) => (
          <div key={img.id} className="card">
            <img src={`${API_URL}${img.url}`} alt={img.title} />
            <h2>{img.title}</h2>
            <input
              type="text"
              placeholder="New title"
              onChange={(e) => setNewTitleValue(img.id, e.target.value)}
            />
            <div className="buttons">
              <button onClick={() => updateImage(img.id)}>Update</button>
              <button onClick={() => deleteImage(img.id)}>Delete</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}