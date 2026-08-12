import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';

const directory = path.dirname(fileURLToPath(import.meta.url));
const defaultInputDirectory = path.join(directory, 'input');
const defaultOutputDirectory = path.join(directory, 'output');
const repositoryRoot = path.resolve(directory, '../../..');
const temporaryPrefix = '.dom-to-pptx-export-';
const require = createRequire(import.meta.url);
const JSZip = require(path.join(repositoryRoot, '.opencode', 'node_modules', 'jszip'));

const exportStyle = `
<style data-dom-to-pptx-export>
html, body { width: 1920px !important; height: auto !important; overflow: visible !important; }
.deck-viewport, .deck-stage { position: static !important; width: 1920px !important; height: auto !important; overflow: visible !important; transform: none !important; }
.slide { position: relative !important; inset: auto !important; display: block !important; visibility: visible !important; opacity: 1 !important; pointer-events: auto !important; width: 1920px !important; height: 1080px !important; z-index: auto !important; }
.slide .reveal { opacity: 1 !important; transform: none !important; transition: none !important; }
ol.steps li::before { content: none !important; }
.deck-controls, .counter, .edit-hotzone, .edit-toggle { display: none !important; }
</style>`;

const exportScript = `
<script data-dom-to-pptx-export>
(() => {
  const styleProperties = [
    'background-color', 'background-image', 'border-top', 'border-right', 'border-bottom', 'border-left',
    'box-shadow', 'color', 'font-family', 'font-size', 'font-style', 'font-weight', 'letter-spacing',
    'line-height', 'opacity', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'text-align',
    'text-decoration', 'text-transform', 'vertical-align', 'white-space', 'word-break', 'word-spacing',
  ];

  function captureComputedStyles(source) {
    const styles = window.getComputedStyle(source);
    const values = {};
    for (const property of styleProperties) {
      values[property] = styles.getPropertyValue(property);
    }
    return values;
  }

  function applyComputedStyles(target, values) {
    for (const [property, value] of Object.entries(values)) {
      target.style.setProperty(property, value);
    }
  }

  for (const table of document.querySelectorAll('table')) {
    const tableRect = table.getBoundingClientRect();
    if (tableRect.width === 0 || tableRect.height === 0) continue;

    const slide = table.closest('.slide');
    if (!slide) continue;

    const slideRect = slide.getBoundingClientRect();
    const tableStyles = window.getComputedStyle(table);
    const placeholder = document.createElement('div');
    placeholder.style.setProperty('display', 'block');
    placeholder.style.setProperty('box-sizing', 'border-box');
    placeholder.style.setProperty('width', tableRect.width + 'px');
    placeholder.style.setProperty('height', tableRect.height + 'px');
    placeholder.style.setProperty('margin-top', tableStyles.marginTop);
    placeholder.style.setProperty('margin-right', tableStyles.marginRight);
    placeholder.style.setProperty('margin-bottom', tableStyles.marginBottom);
    placeholder.style.setProperty('margin-left', tableStyles.marginLeft);

    const cells = [];
    for (const row of table.rows) {
      for (const cell of row.cells) {
        cells.push({
          cell,
          rect: cell.getBoundingClientRect(),
          styles: captureComputedStyles(cell),
          descendantStyles: new Map(
            Array.from(cell.querySelectorAll('*'), (descendant) => [
              descendant,
              captureComputedStyles(descendant),
            ]),
          ),
        });
      }
    }

    for (const { cell, rect, styles, descendantStyles } of cells) {
        const replacementCell = document.createElement('div');
        applyComputedStyles(replacementCell, styles);
        replacementCell.style.setProperty('position', 'absolute');
        replacementCell.style.setProperty('box-sizing', 'border-box');
        replacementCell.style.setProperty('overflow', 'hidden');
        replacementCell.style.setProperty('left', rect.left - slideRect.left + 'px');
        replacementCell.style.setProperty('top', rect.top - slideRect.top + 'px');
        replacementCell.style.setProperty('width', rect.width + 'px');
        replacementCell.style.setProperty('height', rect.height + 'px');
        for (const [descendant, descendantStyleValues] of descendantStyles) {
          applyComputedStyles(descendant, descendantStyleValues);
        }
        replacementCell.replaceChildren(...cell.childNodes);
        slide.append(replacementCell);
    }

    table.replaceWith(placeholder);
  }
})();
</script>`;

function usage() {
  console.log('Usage: node export.mjs [<input-file.html | input-directory> ...] [--output <directory>]');
  console.log('Without inputs, exports every HTML file in the project input/ directory to output/.');
  console.log('A directory input exports its direct HTML files. Other files export beside their source by default.');
}

async function resolveSourcePath(source) {
  const candidate = path.resolve(process.cwd(), source);
  try {
    await stat(candidate);
    return candidate;
  } catch (error) {
    if (error.code !== 'ENOENT' || path.isAbsolute(source) || source.includes('/') || source.includes('\\')) {
      throw error;
    }
  }

  return path.join(defaultInputDirectory, source);
}

async function getInputPaths(arguments_) {
  if (arguments_.includes('--help') || arguments_.includes('-h')) {
    usage();
    process.exit(0);
  }

  const sourceNames = [];
  let outputDirectory;
  for (let index = 0; index < arguments_.length; index += 1) {
    const argument = arguments_[index];
    if (argument === '--output' || argument === '-o') {
      const output = arguments_[index + 1];
      if (!output || output.startsWith('-')) {
        throw new Error(`${argument} requires an output directory`);
      }
      if (outputDirectory) {
        throw new Error('Specify --output only once');
      }
      outputDirectory = path.resolve(process.cwd(), output);
      index += 1;
      continue;
    }
    if (argument.startsWith('-')) {
      throw new Error(`Unknown option: ${argument}`);
    }
    sourceNames.push(argument);
  }

  const sources = sourceNames.length > 0 ? sourceNames : [defaultInputDirectory];
  const inputPaths = [];
  for (const source of sources) {
    const sourcePath = await resolveSourcePath(source);
    const sourceStats = await stat(sourcePath);
    if (sourceStats.isFile()) {
      if (path.extname(sourcePath).toLowerCase() !== '.html') {
        throw new Error(`Input must be an HTML file or directory: ${source}`);
      }
      inputPaths.push(sourcePath);
      continue;
    }
    if (!sourceStats.isDirectory()) {
      throw new Error(`Input must be an HTML file or directory: ${source}`);
    }

    const htmlFiles = (await readdir(sourcePath, { withFileTypes: true }))
      .filter((entry) => entry.isFile() && entry.name.endsWith('.html') && !entry.name.startsWith(temporaryPrefix))
      .map((entry) => path.join(sourcePath, entry.name));
    if (htmlFiles.length === 0) {
      throw new Error(`No HTML files found in ${sourcePath}`);
    }
    inputPaths.push(...htmlFiles);
  }

  const outputPaths = new Set();
  return inputPaths.map((inputPath) => {
    const relativeToDefaultInput = path.relative(defaultInputDirectory, inputPath);
    const isDefaultInput = !relativeToDefaultInput.startsWith('..') && !path.isAbsolute(relativeToDefaultInput);
    const destinationDirectory = outputDirectory ?? (isDefaultInput ? defaultOutputDirectory : path.dirname(inputPath));
    const outputPath = path.join(destinationDirectory, `${path.basename(inputPath, path.extname(inputPath))}.pptx`);
    if (outputPaths.has(outputPath)) {
      throw new Error(`Multiple inputs would overwrite ${outputPath}; use --output with unique file names`);
    }
    outputPaths.add(outputPath);
    return { inputPath, outputPath };
  });
}

function run(command, arguments_) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, arguments_, { cwd: repositoryRoot, stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`dom-to-pptx exited with code ${code}`));
      }
    });
  });
}

async function normalizePresentationXml(outputPath, hasSpeakerNotes) {
  const pptx = await JSZip.loadAsync(await readFile(outputPath));
  const presentation = pptx.file('ppt/presentation.xml');
  if (!presentation) {
    throw new Error(`Missing ppt/presentation.xml in ${outputPath}`);
  }

  const xml = await presentation.async('string');
  // The generated binary font records prompt PowerPoint to repair the deck.
  for (const partName of Object.keys(pptx.files)) {
    if (partName.startsWith('ppt/fonts/')) {
      pptx.remove(partName);
    }
  }
  let presentationXml = xml.replace(/<p:embeddedFontLst>[\s\S]*?<\/p:embeddedFontLst>/, '');

  const presentationRelationships = pptx.file('ppt/_rels/presentation.xml.rels');
  if (presentationRelationships) {
    const relationships = await presentationRelationships.async('string');
    pptx.file(
      'ppt/_rels/presentation.xml.rels',
      relationships.replace(/<Relationship\b(?=[^>]*Type="[^"]*\/font")[^>]*\/>/g, ''),
    );
  }

  if (!hasSpeakerNotes) {
    // PptxGenJS emits empty notes parts that cause PowerPoint to repair the deck.
    for (const partName of Object.keys(pptx.files)) {
      if (partName.startsWith('ppt/notesMasters/') || partName.startsWith('ppt/notesSlides/')) {
        pptx.remove(partName);
      }
    }

    presentationXml = presentationXml.replace(/<p:notesMasterIdLst>[\s\S]*?<\/p:notesMasterIdLst>/, '');

    const normalizedPresentationRelationships = pptx.file('ppt/_rels/presentation.xml.rels');
    if (normalizedPresentationRelationships) {
      const relationships = await normalizedPresentationRelationships.async('string');
      pptx.file(
        'ppt/_rels/presentation.xml.rels',
        relationships.replace(/<Relationship\b(?=[^>]*Type="[^"]*\/notesMaster")[^>]*\/>/g, ''),
      );
    }

    for (const partName of Object.keys(pptx.files)) {
      if (!/^ppt\/slides\/_rels\/slide\d+\.xml\.rels$/.test(partName)) continue;
      const relationships = await pptx.file(partName).async('string');
      pptx.file(partName, relationships.replace(/<Relationship\b(?=[^>]*Type="[^"]*\/notesSlide")[^>]*\/>/g, ''));
    }

    const contentTypes = pptx.file('[Content_Types].xml');
    if (contentTypes) {
      const types = await contentTypes.async('string');
      pptx.file(
        '[Content_Types].xml',
        types.replace(/<Override\b(?=[^>]*PartName="\/ppt\/notes(?:Masters|Slides)\/)[^>]*\/>/g, ''),
      );
    }

    pptx.file('ppt/presentation.xml', presentationXml);
    await writeFile(outputPath, await pptx.generateAsync({ type: 'nodebuffer' }));
    return;
  }

  const notesMaster = presentationXml.match(/<p:notesMasterIdLst>[\s\S]*?<\/p:notesMasterIdLst>/)?.[0];
  if (!notesMaster) {
    pptx.file('ppt/presentation.xml', presentationXml);
    await writeFile(outputPath, await pptx.generateAsync({ type: 'nodebuffer' }));
    return;
  }

  const normalized = presentationXml
    .replace(notesMaster, '')
    .replace(/(<p:sldMasterIdLst>[\s\S]*?<\/p:sldMasterIdLst>)/, `$1${notesMaster}`);
  if (normalized === presentationXml) {
    throw new Error(`Unable to normalize notes-master ordering in ${outputPath}`);
  }

  pptx.file('ppt/presentation.xml', normalized);
  await writeFile(outputPath, await pptx.generateAsync({ type: 'nodebuffer' }));
}

async function exportFile(inputPath, outputPath) {
  const source = await readFile(inputPath, 'utf8');
  if (!source.includes('</head>') || !source.includes('</body>')) {
    throw new Error(`Missing </head> or </body> in ${inputPath}`);
  }

  const temporaryPath = path.join(
    path.dirname(inputPath),
    `${temporaryPrefix}${process.pid}-${path.basename(inputPath)}`,
  );
  const title = source.match(/<title>\s*([^<]+?)\s*<\/title>/i)?.[1].trim();
  const hasSpeakerNotes = source.includes('data-pptx-notes');

  const exportSource = source
    .replace('</head>', `${exportStyle}\n</head>`)
    .replace('</body>', `${exportScript}\n</body>`);
  await writeFile(temporaryPath, exportSource, 'utf8');

  try {
    await mkdir(path.dirname(outputPath), { recursive: true });
    const cliPath = path.join(
      repositoryRoot,
      '.opencode',
      'node_modules',
      'dom-to-pptx',
      'bin',
      'cli-main.js',
    );
    const arguments_ = [
      cliPath,
      'export',
      temporaryPath,
      '--output',
      outputPath,
      '--inject',
    ];
    if (title) {
      arguments_.push('--title', title);
    }

    await run(process.execPath, arguments_);
    await normalizePresentationXml(outputPath, hasSpeakerNotes);
  } finally {
    await rm(temporaryPath, { force: true });
  }
}

const exports = await getInputPaths(process.argv.slice(2));

if (exports.length === 0) {
  throw new Error('No HTML files selected for export');
}

for (const { inputPath, outputPath } of exports) {
  console.log(`\nExporting ${path.relative(repositoryRoot, inputPath)}`);
  await exportFile(inputPath, outputPath);
}
