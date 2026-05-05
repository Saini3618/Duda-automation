// ============================================================
// server.js — Express backend for DOCX to HTML + JSON conversion
// ============================================================

const express    = require('express');
const multer     = require('multer');
const mammoth    = require('mammoth');
const chokidar   = require('chokidar');
const { parse }  = require('node-html-parser');
const path       = require('path');
const fs         = require('fs');

const app  = express();
const PORT = process.env.PORT || 3000;

// ─── Serve static files from /public ────────────────────────
app.use(express.static(path.join(__dirname, 'public')));

// ─── Folder paths ────────────────────────────────────────────
const uploadsDir    = path.join(__dirname, 'uploads');
const inputDocsDir  = path.join(__dirname, 'input-docs');
const outputHtmlDir = path.join(__dirname, 'output-html');
const outputJsonDir = path.join(__dirname, 'output-json'); // ← NEW

[uploadsDir, inputDocsDir, outputHtmlDir, outputJsonDir].forEach(dir => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

// ─── Custom Mammoth styleMap ──────────────────────────────────
const styleMap = [
  "p[style-name='Title']     => h1:fresh",
  "p[style-name='Heading 1'] => h1:fresh",
  "p[style-name='Heading 2'] => h2:fresh",
  "p[style-name='Heading 3'] => h3:fresh",
  "p[style-name='Heading 4'] => h4:fresh",
  "p[style-name='Normal']    => p:fresh"
];

// ============================================================
// parseHtmlToJson — converts Mammoth HTML into structured JSON
// ============================================================
/**
 * Parses the raw HTML string from Mammoth and returns an array
 * of structured objects, each with:
 *   { type: 'h1'|'h2'|'h3'|'h4'|'p', text: '...' }
 *
 * Skips empty elements and anchor-only nodes.
 */
function parseHtmlToJson(html, docTitle) {
  const root     = parse(html);
  const elements = [];
  const tags     = ['h1', 'h2', 'h3', 'h4', 'p'];

  root.childNodes.forEach(node => {
    const tag = node.rawTagName; // e.g. 'h1', 'p', etc.
    if (!tags.includes(tag)) return;

    // Get plain text, strip anchor tags but keep their text
    let text = node.text.trim();

    // Skip blank nodes or nodes that are just anchors with no text
    if (!text) return;

    elements.push({ type: tag, text });
  });

  return {
    title:       docTitle,
    convertedAt: new Date().toISOString(),
    totalElements: elements.length,
    headings: {
      h1: elements.filter(e => e.type === 'h1').length,
      h2: elements.filter(e => e.type === 'h2').length,
      h3: elements.filter(e => e.type === 'h3').length,
      h4: elements.filter(e => e.type === 'h4').length,
    },
    elements
  };
}

// ─── Shared conversion function ──────────────────────────────
async function convertDocxToHtml(filePath) {
  const result = await mammoth.convertToHtml({ path: filePath }, { styleMap });
  return {
    html:     result.value,
    messages: result.messages.map(m => ({ type: m.type, message: m.message }))
  };
}

// ─── Multer config ────────────────────────────────────────────
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename:    (req, file, cb) => cb(null, `${Date.now()}-${file.originalname}`)
});
const fileFilter = (req, file, cb) => {
  const ext  = path.extname(file.originalname).toLowerCase();
  const mime = file.mimetype;
  const isDocx =
    ext === '.docx' &&
    (mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
     mime === 'application/octet-stream');
  isDocx ? cb(null, true) : cb(new Error('Only .docx files are allowed!'), false);
};
const upload = multer({ storage, fileFilter, limits: { fileSize: 10 * 1024 * 1024 } });

// ─── POST /convert — browser upload ──────────────────────────
app.post('/convert', upload.single('docxFile'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({
      success: false,
      error: 'No file uploaded or invalid file type. Please upload a .docx file.'
    });
  }

  const filePath = req.file.path;
  const baseName = path.basename(req.file.originalname, '.docx');

  try {
    const { html, messages } = await convertDocxToHtml(filePath);

    // Build structured JSON from the HTML
    const jsonData = parseHtmlToJson(html, baseName);

    fs.unlink(filePath, () => {});

    // Return HTML + JSON + messages to the frontend
    return res.json({ success: true, html, json: jsonData, messages });

  } catch (err) {
    fs.unlink(filePath, () => {});
    console.error('Conversion error:', err);
    return res.status(500).json({ success: false, error: 'Failed to convert: ' + err.message });
  }
});

// ─── GET /output-files — list auto-converted files ───────────
app.get('/output-files', (req, res) => {
  try {
    const files = fs.readdirSync(outputHtmlDir)
      .filter(f => f.endsWith('.html'))
      .map(f => {
        const stat = fs.statSync(path.join(outputHtmlDir, f));
        return { name: f, size: stat.size, created: stat.birthtime };
      })
      .sort((a, b) => new Date(b.created) - new Date(a.created));
    res.json({ success: true, files });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ─── GET /output-files/:filename — serve HTML file ───────────
app.get('/output-files/:filename', (req, res) => {
  const safeName = path.basename(req.params.filename);
  const filePath = path.join(outputHtmlDir, safeName);
  if (!fs.existsSync(filePath) || !safeName.endsWith('.html')) {
    return res.status(404).json({ success: false, error: 'File not found.' });
  }
  const html = fs.readFileSync(filePath, 'utf-8');
  res.json({ success: true, html, filename: safeName });
});

// ─── GET /output-json/:filename — serve JSON file ────────────
app.get('/output-json/:filename', (req, res) => {
  const safeName = path.basename(req.params.filename);
  const filePath = path.join(outputJsonDir, safeName);
  if (!fs.existsSync(filePath) || !safeName.endsWith('.json')) {
    return res.status(404).json({ success: false, error: 'JSON file not found.' });
  }
  const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  res.json({ success: true, data, filename: safeName });
});

// ─── File Watcher — watches input-docs/ ──────────────────────
console.log(`\n📂  Drop your .docx files into: ${inputDocsDir}`);

const watcher = chokidar.watch(inputDocsDir, {
  persistent: true,
  ignoreInitial: false,
  awaitWriteFinish: { stabilityThreshold: 800, pollInterval: 100 }
});

watcher.on('add', async (filePath) => {
  if (path.extname(filePath).toLowerCase() !== '.docx') return;

  const baseName   = path.basename(filePath, '.docx');
  const htmlOutput = path.join(outputHtmlDir, `${baseName}.html`);
  const jsonOutput = path.join(outputJsonDir, `${baseName}.json`);

  console.log(`\n🔄  Detected: ${path.basename(filePath)} — converting...`);

  try {
    const { html, messages } = await convertDocxToHtml(filePath);

    // ── Save HTML file ───────────────────────────────────────
    const fullHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${baseName}</title>
  <style>
    body { font-family: 'Segoe UI', sans-serif; max-width: 860px; margin: 40px auto; padding: 0 24px; line-height: 1.7; color: #1e293b; }
    h1 { font-size: 2rem; margin-bottom: 0.4rem; }
    h2 { font-size: 1.5rem; color: #4f46e5; }
    h3 { font-size: 1.2rem; color: #475569; }
    h4 { font-size: 1rem; text-transform: uppercase; letter-spacing: 0.05em; color: #0ea5e9; }
    p  { color: #334155; margin-bottom: 0.75rem; }
  </style>
</head>
<body>
${html}
</body>
</html>`;
    fs.writeFileSync(htmlOutput, fullHtml, 'utf-8');
    console.log(`✅  HTML saved → ${htmlOutput}`);

    // ── Build + Save JSON file ───────────────────────────────
    const jsonData = parseHtmlToJson(html, baseName);
    fs.writeFileSync(jsonOutput, JSON.stringify(jsonData, null, 2), 'utf-8');
    console.log(`✅  JSON saved → ${jsonOutput}`);
    console.log(`📊  Elements: h1×${jsonData.headings.h1}  h2×${jsonData.headings.h2}  h3×${jsonData.headings.h3}  h4×${jsonData.headings.h4}  total×${jsonData.totalElements}`);

    if (messages.length > 0) {
      console.log(`⚠️   Warnings (${messages.length}):`);
      messages.forEach(m => console.log(`     [${m.type}] ${m.message}`));
    }

  } catch (err) {
    console.error(`❌  Failed to convert ${path.basename(filePath)}:`, err.message);
  }
});

watcher.on('error', err => console.error('Watcher error:', err));

// ─── Global error handler ─────────────────────────────────────
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE')
      return res.status(400).json({ success: false, error: 'File too large. Max 10 MB.' });
    return res.status(400).json({ success: false, error: err.message });
  }
  if (err) return res.status(400).json({ success: false, error: err.message });
  next();
});

// ─── Start server ─────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n✅  Server running  → http://localhost:${PORT}`);
  console.log(`📂  Drop .docx here → ${inputDocsDir}`);
  console.log(`📁  HTML output     → ${outputHtmlDir}`);
  console.log(`📋  JSON output     → ${outputJsonDir}\n`);
});
