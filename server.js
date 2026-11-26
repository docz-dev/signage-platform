const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());

// Povečamo dovoljeno velikost zahtevkov v Expressu na 500 MB
app.use(express.json({ limit: '500mb' }));
app.use(express.urlencoded({ limit: '500mb', extended: true }));

const UPLOADS_DIR = path.join(__dirname, 'uploads');
const DATA_FILE = path.join(__dirname, 'data.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const initialData = {
  screens: [
    {
      id: "vhod",
      name: "Glavni vhod (Zaslon 1)",
      refreshIntervalSeconds: 15,
      items: []
    },
    {
      id: "spalnice",
      name: "Oddelek Spalnice (Zaslon 2)",
      refreshIntervalSeconds: 15,
      items: []
    },
    {
      id: "kuhinje",
      name: "Oddelek Kuhinje (Zaslon 3)",
      refreshIntervalSeconds: 15,
      items: []
    }
  ]
};

function readData() {
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(initialData, null, 2));
    return initialData;
  }
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
  } catch (e) {
    return initialData;
  }
}

function saveData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, UPLOADS_DIR);
  },
  filename: function (req, file, cb) {
    const safeName = file.originalname.replace(/\s+/g, '-').replace(/[^a-zA-Z0-9._-]/g, '');
    cb(null, `${Date.now()}-${safeName}`);
  }
});

// Povečamo omejitev Multerja na 300 MB
const upload = multer({ 
  storage: storage,
  limits: { 
    fileSize: 300 * 1024 * 1024 // 300 MB
  }
});

app.use('/uploads', express.static(UPLOADS_DIR));
app.use(express.static(PUBLIC_DIR));

app.get('/', (req, res) => {
  res.redirect('/admin.html');
});

app.get('/api/screens', (req, res) => {
  res.json(readData());
});

app.post('/api/screens', (req, res) => {
  const { id, name } = req.body;
  if (!id || !name) return res.status(400).json({ error: 'Manjka ID ali ime' });

  const data = readData();
  const cleanId = id.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  if (data.screens.some(s => s.id === cleanId)) {
    return res.status(400).json({ error: 'Zaslon že obstaja' });
  }

  data.screens.push({
    id: cleanId,
    name: name.trim(),
    refreshIntervalSeconds: 15,
    items: []
  });
  saveData(data);
  res.json({ success: true, screens: data.screens });
});

// Nalaganje z lovljenjem specifičnih napak (npr. prevelika datoteka)
app.post('/api/upload/:screenId', (req, res) => {
  const uploadSingle = upload.single('mediaFile');

  uploadSingle(req, res, function (err) {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ error: 'Datoteka je prevelika! Omejitev je 300 MB.' });
      }
      return res.status(400).json({ error: `Napaka pri nalaganju: ${err.message}` });
    } else if (err) {
      return res.status(500).json({ error: `Neznana napaka strežnika: ${err.message}` });
    }

    const { screenId } = req.params;
    const duration = parseInt(req.body.duration) || 7;
    const file = req.file;

    if (!file) {
      return res.status(400).json({ error: 'Datoteka ni bila prejeta.' });
    }

    const isVideo = file.mimetype.startsWith('video/') || file.originalname.toLowerCase().endsWith('.mp4');
    const type = isVideo ? 'video' : 'image';
    const fileUrl = `/uploads/${file.filename}`;

    const data = readData();
    const screen = data.screens.find(s => s.id === screenId);
    if (!screen) return res.status(404).json({ error: 'Zaslon ne obstaja.' });

    const newItem = {
      id: 'item-' + Date.now(),
      type: type,
      url: fileUrl,
      filename: file.originalname,
      duration: isVideo && (!req.body.duration || req.body.duration === '0') ? 0 : duration
    };

    screen.items.push(newItem);
    saveData(data);

    res.json({ success: true, item: newItem, screen: screen });
  });
});

app.put('/api/screens/:screenId/items', (req, res) => {
  const { screenId } = req.params;
  const { items } = req.body;

  const data = readData();
  const screen = data.screens.find(s => s.id === screenId);
  if (!screen) return res.status(404).json({ error: 'Zaslon ne obstaja' });

  screen.items = items;
  saveData(data);
  res.json({ success: true, screen: screen });
});

app.get('/api/playlist/:screenId', (req, res) => {
  const { screenId } = req.params;
  const data = readData();
  const screen = data.screens.find(s => s.id === screenId) || data.screens[0];

  if (!screen) {
    return res.json({ version: 1, refreshIntervalSeconds: 15, items: [] });
  }

  res.json({
    version: Date.now(),
    screenId: screen.id,
    screenName: screen.name,
    refreshIntervalSeconds: screen.refreshIntervalSeconds || 15,
    items: screen.items
  });
});

const server = app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

// Povečamo timeout strežnika na 5 minut za prenos velikih videoposnetkov
server.timeout = 300000;
