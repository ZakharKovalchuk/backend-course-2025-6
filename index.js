const express = require('express');
const { program } = require('commander');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const swaggerUi = require('swagger-ui-express');
const swaggerJsdoc = require('swagger-jsdoc');

// --- 1. Налаштування Commander (CLI аргументи) ---
program
  .requiredOption('-H, --host <type>', 'Server address') // Виправлено на велику літеру -H
  .requiredOption('-p, --port <number>', 'Server port')
  .requiredOption('-c, --cache <path>', 'Cache directory path');

program.parse(process.argv);
const options = program.opts();

// --- 2. Підготовка директорії для кешу ---
const cacheDir = path.resolve(options.cache);
if (!fs.existsSync(cacheDir)) {
  fs.mkdirSync(cacheDir, { recursive: true });
  console.log(`Created cache directory: ${cacheDir}`);
}

// --- 3. Налаштування Express та Multer ---
const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, cacheDir);
  },
  filename: function (req, file, cb) {
    const ext = path.extname(file.originalname);
    const filename = `${Date.now()}${ext}`;
    cb(null, filename);
  }
});
const upload = multer({ storage: storage });

// База даних (в пам'яті)
let inventory = [];

// --- 4. Swagger конфігурація ---
const swaggerOptions = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Inventory API',
      version: '1.0.0',
      description: 'Lab 6 Inventory Service',
    },
    servers: [
      { url: `http://${options.host}:${options.port}` }
    ],
  },
  apis: ['./index.js'], 
};

const swaggerDocs = swaggerJsdoc(swaggerOptions);
app.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocs));

// --- 5. Ендпоінти ---

// HTML Форми
app.get('/RegisterForm.html', (req, res) => res.sendFile(path.join(__dirname, 'RegisterForm.html')));
app.get('/SearchForm.html', (req, res) => res.sendFile(path.join(__dirname, 'SearchForm.html')));

/**
 * @swagger
 * /register:
 *   post:
 *     summary: Register a new item
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               inventory_name:
 *                 type: string
 *               description:
 *                 type: string
 *               photo:
 *                 type: string
 *                 format: binary
 *     responses:
 *       201:
 *         description: Created
 *       400:
 *         description: Bad Request
 */

app.post('/register', upload.single('photo'), (req, res) => {
  const { inventory_name, description } = req.body;

  if (!inventory_name) {
    if (req.file) fs.unlinkSync(req.file.path);
    return res.status(400).send('Inventory name is required');
  }

  const newItem = {
    id: Date.now().toString(),
    name: inventory_name,
    description: description || '',
    photo: req.file ? req.file.filename : null
  };

  inventory.push(newItem);
  res.status(201).json(newItem);
});

/**
 * @swagger
 * /inventory:
 *   get:
 *     summary: Get all inventory items
 *     responses:
 *       200:
 *         description: List of items
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 type: object
 */

app.get('/inventory', (req, res) => {
  const response = inventory.map(item => ({
    ...item,
    photoUrl: item.photo ? `http://${options.host}:${options.port}/inventory/${item.id}/photo` : null
  }));
  res.status(200).json(response);
});

/**
 * @swagger
 * /inventory/{id}:
 *   get:
 *     summary: Get item by ID
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: ID of the item
 *     responses:
 *       200:
 *         description: Item data
 *       404:
 *         description: Not found
 */

app.get('/inventory/:id', (req, res) => {
  const item = inventory.find(i => i.id === req.params.id);
  if (!item) return res.status(404).send('Not Found');

  const response = {
    ...item,
    photoUrl: item.photo ? `http://${options.host}:${options.port}/inventory/${item.id}/photo` : null
  };
  res.json(response);
});

/**
 * @swagger
 * /inventory/{id}:
 *   put:
 *     summary: Update item name or description
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: ID of the item
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               description:
 *                 type: string
 *     responses:
 *       200:
 *         description: Updated
 *       404:
 *         description: Not found
 */

app.put('/inventory/:id', (req, res) => {
  const item = inventory.find(i => i.id === req.params.id);
  if (!item) return res.status(404).send('Not Found');

  const { name, description } = req.body;
  if (name) item.name = name;
  if (description) item.description = description;

  res.json(item);
});

/**
 * @swagger
 * /inventory/{id}:
 *   delete:
 *     summary: Delete an item
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: ID of the item
 *     responses:
 *       200:
 *         description: Deleted
 *       404:
 *         description: Not found
 */

app.delete('/inventory/:id', (req, res) => {
  const index = inventory.findIndex(i => i.id === req.params.id);
  if (index === -1) return res.status(404).send('Not Found');

  const [deletedItem] = inventory.splice(index, 1);
  
  if (deletedItem.photo) {
    const photoPath = path.join(cacheDir, deletedItem.photo);
    if (fs.existsSync(photoPath)) fs.unlinkSync(photoPath);
  }

  res.status(200).send('Deleted');
});

// GET Photo
app.get('/inventory/:id/photo', (req, res) => {
  const item = inventory.find(i => i.id === req.params.id);
  if (!item || !item.photo) return res.status(404).send('Not Found');

  const photoPath = path.join(cacheDir, item.photo);
  if (!fs.existsSync(photoPath)) return res.status(404).send('Photo file missing');

  res.setHeader('Content-Type', 'image/jpeg');
  res.sendFile(photoPath);
});

/**
 * @swagger
 * /inventory/{id}/photo:
 *   put:
 *     summary: Update item photo
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: ID of the item
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               photo:
 *                 type: string
 *                 format: binary
 *     responses:
 *       200:
 *         description: Photo updated
 *       404:
 *         description: Not found
 */

app.put('/inventory/:id/photo', upload.single('photo'), (req, res) => {
  const item = inventory.find(i => i.id === req.params.id);
  if (!item) {
    if (req.file) fs.unlinkSync(req.file.path);
    return res.status(404).send('Not Found');
  }

  if (item.photo) {
    const oldPath = path.join(cacheDir, item.photo);
    if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
  }

  if (req.file) {
    item.photo = req.file.filename;
    res.status(200).send('Photo updated');
  } else {
    res.status(400).send('No photo uploaded');
  }
});

/**
 * @swagger
 * /search:
 *   post:
 *     summary: Search item by ID
 *     requestBody:
 *       required: true
 *       content:
 *         application/x-www-form-urlencoded:
 *           schema:
 *             type: object
 *             properties:
 *               id:
 *                 type: string
 *               has_photo:
 *                 type: string
 *     responses:
 *       200:
 *         description: Item found
 *       404:
 *         description: Not found
 */

app.post('/search', (req, res) => {
  const { id, has_photo } = req.body;
  
  const item = inventory.find(i => i.id === id);
  if (!item) return res.status(404).send('Not Found');

  let response = { ...item };
  
  if (has_photo && item.photo) {
     const photoLink = `http://${options.host}:${options.port}/inventory/${item.id}/photo`;
     response.description += ` [Photo: ${photoLink}]`;
  }

  res.json(response);
});

app.use((req, res) => {
  res.status(404).send('Not Found');
});

app.listen(options.port, options.host, () => {
  console.log(`Server is running at http://${options.host}:${options.port}`);
  console.log(`Swagger docs at http://${options.host}:${options.port}/docs`);
});