// ============================================================
// script.js — Frontend logic for DOCX → HTML Converter
// ============================================================

// ── DOM references ──────────────────────────────────────────
const dropZone       = document.getElementById('dropZone');
const fileInput      = document.getElementById('fileInput');
const fileBadge      = document.getElementById('fileBadge');
const fileNameLabel  = document.getElementById('fileNameLabel');
const removeFileBtn  = document.getElementById('removeFileBtn');
const convertBtn     = document.getElementById('convertBtn');
const btnText        = convertBtn.querySelector('.btn-text');
const btnSpinner     = document.getElementById('btnSpinner');
const errorAlert     = document.getElementById('errorAlert');

const resultsSection = document.getElementById('resultsSection');
const warningsCard   = document.getElementById('warningsCard');
const warningsList   = document.getElementById('warningsList');
const htmlPreview    = document.getElementById('htmlPreview');
const rawHtmlArea    = document.getElementById('rawHtml');
const copyBtn        = document.getElementById('copyBtn');
const convertAgainBtn= document.getElementById('convertAgainBtn');

const tabPreview     = document.getElementById('tabPreview');
const tabRaw         = document.getElementById('tabRaw');
const previewPanel   = document.getElementById('previewPanel');
const rawPanel       = document.getElementById('rawPanel');

// ── State ────────────────────────────────────────────────────
let selectedFile = null;

// ============================================================
// 1. File Selection — via input click or drag & drop
// ============================================================

// When user picks file via the hidden <input>
fileInput.addEventListener('change', () => {
  handleFileSelect(fileInput.files[0]);
});

// Drag-and-drop events on the drop zone
dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();               // required to allow drop
  dropZone.classList.add('drag-over');
});

dropZone.addEventListener('dragleave', () => {
  dropZone.classList.remove('drag-over');
});

dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropZone.classList.remove('drag-over');
  const file = e.dataTransfer.files[0];
  handleFileSelect(file);
});

// Keyboard accessibility: press Enter/Space to open file dialog
dropZone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fileInput.click();
  }
});

// ── handleFileSelect: validate and store chosen file ─────────
function handleFileSelect(file) {
  clearError();

  if (!file) return;

  // Client-side type check (.docx)
  if (!file.name.toLowerCase().endsWith('.docx')) {
    showError('⚠️ Invalid file type. Please select a .docx file.');
    resetFileState();
    return;
  }

  // Client-side size check (10 MB)
  if (file.size > 10 * 1024 * 1024) {
    showError('⚠️ File too large. Maximum allowed size is 10 MB.');
    resetFileState();
    return;
  }

  selectedFile = file;

  // Show file badge with truncated name
  fileNameLabel.textContent = file.name;
  fileBadge.classList.remove('hidden');
  convertBtn.disabled = false; // enable convert button
}

// ── Remove selected file ─────────────────────────────────────
removeFileBtn.addEventListener('click', () => {
  resetFileState();
  clearError();
});

function resetFileState() {
  selectedFile = null;
  fileInput.value = '';           // reset native input
  fileBadge.classList.add('hidden');
  convertBtn.disabled = true;
}

// ============================================================
// 2. Convert Button Click — send file to backend
// ============================================================

convertBtn.addEventListener('click', async () => {
  if (!selectedFile) return;

  setLoading(true);
  clearError();
  hideResults();

  // Build multipart FormData — key must match upload.single('docxFile')
  const formData = new FormData();
  formData.append('docxFile', selectedFile);

  try {
    const response = await fetch('/convert', {
      method: 'POST',
      body: formData
      // Do NOT set Content-Type header manually — browser sets it with boundary
    });

    const data = await response.json();

    if (!response.ok || !data.success) {
      // Show server-returned error message
      showError('❌ ' + (data.error || 'Conversion failed. Please try again.'));
      return;
    }

    // ── Success: render results ───────────────────────────────
    renderResults(data.html, data.messages);

  } catch (err) {
    // Network / unexpected error
    showError('❌ Network error: ' + err.message);
  } finally {
    setLoading(false);
  }
});

// ============================================================
// 3. Render Results (preview + raw HTML + warnings)
// ============================================================

function renderResults(html, messages) {
  // ── Rendered HTML preview ─────────────────────────────────
  // We use innerHTML here intentionally — this is the whole point
  // of the app (displaying converted Word content).
  htmlPreview.innerHTML = html || '<p style="color:var(--text-3)">No content was generated.</p>';

  // ── Raw HTML textarea ─────────────────────────────────────
  rawHtmlArea.value = html;

  // ── Warnings from Mammoth ─────────────────────────────────
  if (messages && messages.length > 0) {
    warningsList.innerHTML = '';
    messages.forEach(msg => {
      const li = document.createElement('li');
      // Prepend type badge (warning / error)
      li.textContent = `[${msg.type.toUpperCase()}] ${msg.message}`;
      warningsList.appendChild(li);
    });
    warningsCard.classList.remove('hidden');
  } else {
    warningsCard.classList.add('hidden');
  }

  // Show results section, scroll into view
  resultsSection.classList.remove('hidden');
  resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });

  // Default to Preview tab
  switchTab('previewPanel');
}

// ============================================================
// 4. Tab Switching
// ============================================================

tabPreview.addEventListener('click', () => switchTab('previewPanel'));
tabRaw.addEventListener('click',     () => switchTab('rawPanel'));

function switchTab(targetId) {
  // Update tab button active state
  [tabPreview, tabRaw].forEach(tab => {
    tab.classList.toggle('active', tab.dataset.target === targetId);
  });
  // Show/hide panels
  previewPanel.classList.toggle('hidden', targetId !== 'previewPanel');
  rawPanel.classList.toggle('hidden',     targetId !== 'rawPanel');
}

// ============================================================
// 5. Copy Raw HTML to Clipboard
// ============================================================

copyBtn.addEventListener('click', async () => {
  const text = rawHtmlArea.value;
  if (!text) return;

  try {
    await navigator.clipboard.writeText(text);
    copyBtn.textContent = '✓ Copied!';
    copyBtn.style.background = 'var(--green)';
    copyBtn.style.color = '#fff';
  } catch {
    // Fallback for older browsers
    rawHtmlArea.select();
    document.execCommand('copy');
    copyBtn.textContent = '✓ Copied!';
  }

  // Reset button label after 2 s
  setTimeout(() => {
    copyBtn.textContent = 'Copy';
    copyBtn.style.background = '';
    copyBtn.style.color = '';
  }, 2000);
});

// ============================================================
// 6. Convert Another File — reset everything
// ============================================================

convertAgainBtn.addEventListener('click', () => {
  resetFileState();
  clearError();
  hideResults();
  // Scroll back to upload section
  document.getElementById('uploadSection').scrollIntoView({ behavior: 'smooth' });
});

// ============================================================
// Helper functions
// ============================================================

// Show loading state on the convert button
function setLoading(isLoading) {
  convertBtn.disabled = isLoading;
  btnText.textContent  = isLoading ? 'Converting…' : 'Convert to HTML';
  btnSpinner.classList.toggle('hidden', !isLoading);
}

// Display an error alert
function showError(msg) {
  errorAlert.textContent = msg;
  errorAlert.classList.remove('hidden');
}

// Clear the error alert
function clearError() {
  errorAlert.textContent = '';
  errorAlert.classList.add('hidden');
}

// Hide results section
function hideResults() {
  resultsSection.classList.add('hidden');
  warningsCard.classList.add('hidden');
}

// ============================================================
// 7. Auto-Files Panel — poll /output-files every 3 seconds
//    Shows files converted from the input-docs/ watch folder
// ============================================================

const autoFilesList = document.getElementById('autoFilesList');
let lastFileCount   = -1; // track changes to avoid unnecessary re-renders

async function fetchAutoFiles() {
  try {
    const res  = await fetch('/output-files');
    const data = await res.json();

    if (!data.success) return;

    const files = data.files;

    // Only re-render if the count changed (avoids flicker)
    if (files.length === lastFileCount) return;
    lastFileCount = files.length;

    if (files.length === 0) {
      autoFilesList.innerHTML =
        '<div class="no-files-msg">No files converted yet. Drop a .docx into the <strong>input-docs/</strong> folder!</div>';
      return;
    }

    // Build the file rows
    autoFilesList.innerHTML = '';
    files.forEach(file => {
      const row = document.createElement('div');
      row.className = 'file-row';

      const sizeKb = (file.size / 1024).toFixed(1);

      row.innerHTML = `
        <div class="file-row-icon">&#128196;</div>
        <div class="file-row-info">
          <div class="file-row-name" title="${file.name}">${file.name}</div>
          <div class="file-row-size">${sizeKb} KB</div>
        </div>
        <button class="btn-view-file" data-filename="${file.name}">View</button>
      `;

      // Click "View" → load this file into the main preview
      row.querySelector('.btn-view-file').addEventListener('click', () => {
        loadAutoFile(file.name);
      });

      autoFilesList.appendChild(row);
    });

  } catch (err) {
    // Silently fail — server might not be ready yet
    console.warn('Could not fetch auto-files:', err.message);
  }
}

// Load a specific auto-converted file into the preview
async function loadAutoFile(filename) {
  try {
    const res  = await fetch(`/output-files/${encodeURIComponent(filename)}`);
    const data = await res.json();

    if (!data.success) {
      showError('Could not load file: ' + data.error);
      return;
    }

    // Render in the standard results panel
    renderResults(data.html, []);
  } catch (err) {
    showError('Network error: ' + err.message);
  }
}

// Poll every 3 seconds
fetchAutoFiles();                       // immediate first call
setInterval(fetchAutoFiles, 3000);      // then every 3 s
