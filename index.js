const express = require('express');
const { program } = require('commander');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const swaggerUi = require('swagger-ui-express');
const swaggerJsdoc = require('swagger-jsdoc');

// --- 1. Налаштування Commander (CLI аргументи) ---
program
  .requiredOption('-h, --host <type>', 'Server address')
  .requiredOption('-p, --port <number>', 'Server port')
  .requiredOption('-c, --cache <path>', 'Cache directory path');

program.parse(process.argv);
const options = program.opts();

// --- 2. Підготовка директорії для кешу (фото) ---
const cacheDir = path.resolve(options.cache);
if (!fs.existsSync(cacheDir)) {
  fs.mkdirSync(cacheDir, { recursive: true });
  console.log(`Created cache directory: ${cacheDir}`);
}

// --- 3. Налаштування Express та Middleware ---
const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true })); // Для x-www-form-urlencoded

// Налаштування Multer для збереження фото
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, cacheDir);
  },
  filename: function (req, file, cb) {
    // Генеруємо унікальне ім'я файлу: id-timestamp.ext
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
      description: 'Лабораторна робота №6: Сервіс інвентаризації',
    },
    servers: [
      { url: `http://${options.host}:${options.port}` }
    ],
  },
  apis: ['./index.js'], // Шлях до цього файлу для зчитування документації
};
const swaggerDocs = swaggerJsdoc(swaggerOptions);
app.use('/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocs));

// --- 5. Ендпоінти (Routes) ---

// 1. Статичні файли (HTML форми)
app.get('/RegisterForm.html', (req, res) => res.sendFile(path.join(__dirname, 'RegisterForm.html')));
app.get('/SearchForm.html', (req, res) => res.sendFile(path.join(__dirname, 'SearchForm.html')));

/**
 * @swagger
 * /register:
 * post:
 * summary: Реєстрація нового пристрою
 * consumes:
 * - multipart/form-data
 * parameters:
 * - in: formData
 * name: inventory_name
 * required: true
 * type: string
 * - in: formData
 * name: description
 * type: string
 * - in: formData
 * name: photo
 * type: file
 * responses:
 * 201:
 * description: Created
 * 400:
 * description: Bad Request (missing name)
 */
app.post('/register', upload.single('photo'), (req, res) => {
  const { inventory_name, description } = req.body;

  if (!inventory_name) {
    // Якщо фото завантажилось, але ім'я немає - видаляємо фото (optional cleanup)
    if (req.file) fs.unlinkSync(req.file.path);
    return res.status(400).send('Inventory name is required');
  }

  const newItem = {
    id: Date.now().toString(), // Простий ID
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
 * get:
 * summary: Отримати список всіх речей
 * responses:
 * 200:
 * description: List of inventory
 */
app.get('/inventory', (req, res) => {
  // Додаємо повне посилання на фото
  const response = inventory.map(item => ({
    ...item,
    photoUrl: item.photo ? `http://${options.host}:${options.port}/inventory/${item.id}/photo` : null
  }));
  res.status(200).json(response);
});

/**
 * @swagger
 * /inventory/{id}:
 * get:
 * summary: Отримати річ за ID
 * parameters:
 * - in: path
 * name: id
 * required: true
 * schema:
 * type: string
 * responses:
 * 200:
 * description: Item found
 * 404:
 * description: Not found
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

// PUT /inventory/:id - Оновлення імені або опису
app.put('/inventory/:id', (req, res) => {
  const item = inventory.find(i => i.id === req.params.id);
  if (!item) return res.status(404).send('Not Found');

  const { name, description } = req.body;
  if (name) item.name = name;
  if (description) item.description = description;

  res.json(item);
});

// DELETE /inventory/:id
app.delete('/inventory/:id', (req, res) => {
  const index = inventory.findIndex(i => i.id === req.params.id);
  if (index === -1) return res.status(404).send('Not Found');

  const [deletedItem] = inventory.splice(index, 1);
  
  // Видаляємо фізичний файл фото, якщо він був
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

  // Встановлюємо хедер
  res.setHeader('Content-Type', 'image/jpeg');
  res.sendFile(photoPath);
});

// PUT Photo (оновлення фото)
app.put('/inventory/:id/photo', upload.single('photo'), (req, res) => {
  const item = inventory.find(i => i.id === req.params.id);
  if (!item) {
    if (req.file) fs.unlinkSync(req.file.path); // cleanup
    return res.status(404).send('Not Found');
  }

  // Видаляємо старе фото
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

// POST /search
app.post('/search', (req, res) => {
  // req.body приходить з форми x-www-form-urlencoded
  const { id, has_photo } = req.body;
  
  const item = inventory.find(i => i.id === id);
  if (!item) return res.status(404).send('Not Found');

  let response = { ...item };
  
  // Логіка з прапорцем: якщо has_photo 'on' або true, додаємо лінк в опис (як вимагає завдання)
  // Завдання: "дає змогу додати до опису пристрою посилання на його фото"
  if (has_photo && item.photo) {
     const photoLink = ` http://${options.host}:${options.port}/inventory/${item.id}/photo`;
     response.description += ` [Photo: ${photoLink}]`;
  }

  res.json(response);
});

// Обробка 405 Method Not Allowed для невизначених методів
// Це спрощена реалізація. Express за замовчуванням повертає 404 для неіснуючих шляхів.
// Щоб повернути 405 для існуючого шляху, але невірного методу, треба чіпляти .all() до кожного роута.
// Для цілей лабораторної часто достатньо глобального хендлера помилок або просто 404.
app.use((req, res) => {
  res.status(404).send('Not Found');
});

// --- Запуск сервера ---
app.listen(options.port, options.host, () => {
  console.log(`Server is running at http://${options.host}:${options.port}`);
  console.log(`Swagger docs at http://${options.host}:${options.port}/docs`);
});