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

// Pridobi vse zaslone
app.get('/api/screens', (req, res) => {
  res.json(readData());
});

// Ustvari nov zaslon
app.post('/api/screens', (req, res) => {
  const { id, name } = req.body;
  if (!id || !name || typeof id !== 'string' || typeof name !== 'string') {
    return res.status(400).json({ error: 'Manjka veljaven ID ali ime.' });
  }

  const cleanId = id.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  if (!cleanId) {
    return res.status(400).json({ error: 'ID mora vsebovati vsaj eno črko ali številko.' });
  }

  const data = readData();
  if (data.screens.some(s => s.id === cleanId)) {
    return res.status(400).json({ error: 'Zaslon s tem ID-jem že obstaja.' });
  }

  const newScreen = {
    id: cleanId,
    name: name.trim(),
    refreshIntervalSeconds: 15,
    items: []
  };

  data.screens.push(newScreen);
  saveData(data);
  res.json({ success: true, screen: newScreen, screens: data.screens });
});

// Uredi obstoječ zaslon (ime in/ali ID)
app.put('/api/screens/:screenId', (req, res) => {
  const { screenId } = req.params;
  const { id, name } = req.body;
  if (!id || !name || typeof id !== 'string' || typeof name !== 'string' || !id.trim() || !name.trim()) {
    return res.status(400).json({ error: 'Vnesi veljavno ime in ID zaslona.' });
  }

  const cleanId = id.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  if (!cleanId) {
    return res.status(400).json({ error: 'ID mora vsebovati vsaj eno črko ali številko.' });
  }

  const data = readData();
  const screen = data.screens.find(s => s.id === screenId);
  if (!screen) {
    return res.status(404).json({ error: 'Zaslon ne obstaja.' });
  }

  if (data.screens.some(s => s.id === cleanId && s.id !== screenId)) {
    return res.status(409).json({ error: 'Zaslon s tem ID-jem že obstaja.' });
  }

  screen.id = cleanId;
  screen.name = name.trim();
  saveData(data);
  res.json({ success: true, screen: screen, screens: data.screens });
});

// Izbriši zaslon
app.delete('/api/screens/:screenId', (req, res) => {
  const { screenId } = req.params;
  const data = readData();
  const screenIndex = data.screens.findIndex(s => s.id === screenId);
  if (screenIndex === -1) {
    return res.status(404).json({ error: 'Zaslon ne obstaja.' });
  }

  if (data.screens.length <= 1) {
    return res.status(400).json({ error: 'Ni mogoče izbrisati zadnjega TV-zaslona.' });
  }

  const [removedScreen] = data.screens.splice(screenIndex, 1);

  // Počisti medijske datoteke tega zaslona, če jih ne uporablja noben drug zaslon
  const stillUsedUrls = new Set(data.screens.flatMap(s => (s.items || []).map(item => item.url)));
  for (const item of (removedScreen.items || [])) {
    if (!item.url || stillUsedUrls.has(item.url)) continue;
    const filename = path.basename(item.url);
    const filePath = path.join(UPLOADS_DIR, filename);
    if (path.dirname(filePath) === UPLOADS_DIR && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch (err) {
        console.error('Ni bilo mogoče izbrisati datoteke:', err.message);
      }
    }
  }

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

// Posodobi vrstni red ali seznam vsebin določenega zaslona
app.put('/api/screens/:screenId/items', (req, res) => {
  const { screenId } = req.params;
  const { items } = req.body;

  const data = readData();
  const screen = data.screens.find(s => s.id === screenId);
  if (!screen) return res.status(404).json({ error: 'Zaslon ne obstaja.' });

  screen.items = items;
  saveData(data);
  res.json({ success: true, screen: screen });
});

// Playlist API za predvajalnik na TV-ju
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
