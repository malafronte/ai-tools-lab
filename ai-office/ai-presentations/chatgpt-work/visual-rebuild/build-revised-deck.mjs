import fs from "node:fs/promises";
import path from "node:path";
import { Presentation, PresentationFile } from "@oai/artifact-tool";

const ROOT = "C:/Users/genna/source/repos/ai-tools-lab/ai-office/ai-presentations/chatgpt-work";
const WORK = path.join(ROOT, "visual-rebuild");
const OUTPUT = path.join(ROOT, "come-generano-immagini-e-video-gli-agenti-mooc-v2.pptx");
const HERO = path.join(WORK, "hero-diffusion.png");
const RENDER_DIR = path.join(WORK, "final-renders");
const LAYOUT_DIR = path.join(WORK, "final-layouts");

const C = {
  paper: "#F7FCFE",
  white: "#FFFFFF",
  ink: "#071A2B",
  muted: "#526878",
  blue: "#0098D6",
  blueSoft: "#DDF4FC",
  green: "#008A63",
  greenSoft: "#E2F5EF",
  orange: "#F5A400",
  orangeSoft: "#FFF1CC",
  navy: "#071A2B",
  navy2: "#0B2F47",
  line: "#CFE6EE",
  ghost: "#EAF5F8",
};

const SLIDE_W = 1280;
const SLIDE_H = 720;
const PAGE = { left: 72, top: 58, width: 1136, height: 604 };

async function saveBlob(filePath, blob) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, new Uint8Array(await blob.arrayBuffer()));
}

async function imageBytes(imagePath) {
  const bytes = await fs.readFile(imagePath);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function addRect(slide, x, y, w, h, fill, options = {}) {
  return slide.shapes.add({
    geometry: options.geometry || "rect",
    name: options.name,
    position: { left: x, top: y, width: w, height: h },
    fill,
    line: options.line || { style: "solid", fill: fill, width: 0 },
    borderRadius: options.radius,
    shadow: options.shadow,
  });
}

function addText(slide, value, x, y, w, h, options = {}) {
  const shape = slide.shapes.add({
    geometry: "textbox",
    name: options.name,
    position: { left: x, top: y, width: w, height: h },
    fill: "none",
    line: { style: "solid", fill: "none", width: 0 },
  });
  shape.text = value;
  shape.text.style = {
    fontSize: options.size || 20,
    bold: options.bold ?? false,
    color: options.color || C.ink,
    alignment: options.align || "left",
  };
  return shape;
}

function addLine(slide, x, y, w, color = C.line, weight = 2) {
  return slide.shapes.add({
    geometry: "line",
    position: { left: x, top: y, width: w, height: 0 },
    fill: "none",
    line: { style: "solid", fill: color, width: weight },
  });
}

function addArrow(slide, x, y, w, h, color = C.blue) {
  return addRect(slide, x, y, w, h, color, { geometry: "rightArrow" });
}

function addDot(slide, x, y, diameter, fill) {
  return addRect(slide, x, y, diameter, diameter, fill, { geometry: "ellipse" });
}

function addHeader(slide, section, title, subtitle) {
  addRect(slide, PAGE.left, 58, 34, 4, C.blue);
  addText(slide, section.toUpperCase(), PAGE.left + 48, 48, 260, 20, {
    size: 12,
    bold: true,
    color: C.blue,
  });
  addText(slide, title, PAGE.left, 92, 950, 72, { size: 37, bold: true, color: C.ink });
  if (subtitle) addText(slide, subtitle, PAGE.left, 170, 930, 42, { size: 18, color: C.muted });
}

function addFooter(slide, page) {
  addLine(slide, PAGE.left, 670, PAGE.width, C.line, 1);
  addText(slide, "AI-IO · GENERAZIONE VISIVA", PAGE.left, 682, 300, 18, {
    size: 10,
    bold: true,
    color: C.muted,
  });
  addText(slide, `${String(page).padStart(2, "0")} / 12`, 1110, 682, 98, 18, {
    size: 10,
    bold: true,
    color: C.muted,
    align: "right",
  });
}

function addSourceNotes(slide, number) {
  slide.speakerNotes.textFrame.setText([
    "[Sources]",
    "- Contenuti sintetizzati dal documento fornito dall’utente: come-generano-immagini-e-video-gli-agenti.md.",
    "- Illustrazione della slide 1: immagine generata per questo deck; è una metafora visiva, non evidenza fattuale.",
    `- Slide ${String(number).padStart(2, "0")} di 12.`,
    "[/Sources]",
  ].join("\n"));
  slide.speakerNotes.setVisible(true);
}

function addNode(slide, x, y, w, h, label, desc, color) {
  const node = addRect(slide, x, y, w, h, C.white, {
    geometry: "roundRect",
    radius: 18,
    line: { style: "solid", fill: color, width: 2 },
    shadow: "shadow-sm",
  });
  addRect(slide, x + 18, y + 18, 12, 12, color, { geometry: "ellipse" });
  addText(slide, label, x + 42, y + 16, w - 58, 24, { size: 16, bold: true, color: C.ink });
  addText(slide, desc, x + 20, y + 54, w - 40, h - 66, { size: 14, color: C.muted });
  return node;
}

async function main() {
  const presentation = Presentation.create({ slideSize: { width: SLIDE_W, height: SLIDE_H } });
  const heroBytes = await imageBytes(HERO);

  // 1 — cover
  {
    const slide = presentation.slides.add();
    slide.background.fill = C.paper;
    slide.images.add({
      blob: heroBytes,
      contentType: "image/png",
      alt: "Illustrazione astratta della trasformazione da particelle a fotogrammi video",
      fit: "cover",
      position: { left: 420, top: 0, width: 860, height: 720 },
      geometry: "rect",
    });
    addRect(slide, 0, 0, 555, 720, C.paper);
    addRect(slide, 72, 62, 38, 4, C.blue);
    addText(slide, "AI-IO · MOOC", 126, 52, 220, 20, { size: 12, bold: true, color: C.blue });
    addText(slide, "Come generano\nimmagini e video\ngli agenti AI", 72, 152, 520, 220, {
      size: 54,
      bold: true,
      color: C.ink,
    });
    addText(slide, "Un percorso visivo per capire diffusion,\ntransformer e workflow degli agenti.", 72, 412, 440, 72, {
      size: 22,
      color: C.green,
    });
    addRect(slide, 72, 548, 9, 9, C.orange, { geometry: "rect" });
    addText(slide, "Introduzione per chi inizia", 96, 540, 300, 24, { size: 15, bold: true, color: C.ink });
    addText(slide, "Dai prompt ai pixel, senza scatole nere.", 72, 578, 350, 22, { size: 14, color: C.muted });
    addFooter(slide, 1);
    addSourceNotes(slide, 1);
  }

  // 2 — agent workflow
  {
    const slide = presentation.slides.add();
    slide.background.fill = C.paper;
    addHeader(slide, "IDEA CHIAVE", "Un agente non “disegna”: orchestra un workflow", "La richiesta attraversa specialisti diversi prima di diventare un file.");
    const xs = [72, 345, 618, 891];
    const labels = [
      ["RICHIESTA", "Obiettivo, vincoli\ne formato desiderato", C.blue],
      ["PROMPT", "L’LLM chiarisce\ne arricchisce l’istruzione", C.orange],
      ["MODELLO", "Un generatore crea\nimmagine o video", C.green],
      ["ASSET", "Il risultato viene\nsalvato e restituito", C.blue],
    ];
    for (let i = 0; i < 3; i += 1) addArrow(slide, xs[i] + 204, 345, 42, 18, C.blue);
    labels.forEach(([label, desc, color], index) => addNode(slide, xs[index], 300, 230, 142, label, desc, color));
    addText(slide, "Il punto didattico", 72, 504, 260, 24, { size: 16, bold: true, color: C.orange });
    addText(slide, "L’agente sceglie lo strumento e coordina il passaggio di informazioni; il modello generativo è uno dei suoi strumenti.", 72, 536, 1000, 42, { size: 24, bold: true, color: C.ink });
    addFooter(slide, 2);
    addSourceNotes(slide, 2);
  }

  // 3 — token vs pixel
  {
    const slide = presentation.slides.add();
    slide.background.fill = C.paper;
    addHeader(slide, "DUE PARADIGMI", "Testo e immagini hanno una grammatica diversa", "Per questo i modelli non generano tutto nello stesso modo.");
    addRect(slide, 72, 244, 510, 310, C.navy, { geometry: "roundRect", radius: 28 });
    addText(slide, "TESTO", 108, 280, 180, 20, { size: 12, bold: true, color: C.blue });
    addText(slide, "1 token\nalla volta", 108, 324, 300, 94, { size: 39, bold: true, color: C.white });
    const tokenXs = [110, 215, 320, 425];
    tokenXs.forEach((x, index) => {
      addRect(slide, x, 468, 78, 40, index % 2 === 0 ? C.blue : C.green, { geometry: "roundRect", radius: 12 });
      addText(slide, ["Il", "cielo", "è", "azzurro"][index], x, 478, 78, 18, { size: 12, bold: true, color: C.white, align: "center" });
      if (index < tokenXs.length - 1) addArrow(slide, x + 80, 480, 20, 14, C.orange);
    });
    addRect(slide, 626, 244, 582, 310, C.blueSoft, { geometry: "roundRect", radius: 28 });
    addText(slide, "IMMAGINE", 662, 280, 220, 20, { size: 12, bold: true, color: C.green });
    addText(slide, "una griglia\ndi valori", 662, 324, 300, 94, { size: 39, bold: true, color: C.ink });
    for (let row = 0; row < 4; row += 1) {
      for (let col = 0; col < 7; col += 1) {
        const fills = [C.blue, C.green, C.orange, "#79C8E5"];
        addRect(slide, 938 + col * 32, 330 + row * 32, 24, 24, fills[(row + col) % fills.length], { geometry: "rect", radius: 4 });
      }
    }
    addText(slide, "La diffusion aggiorna l’intera rappresentazione in più passaggi: è una strategia più naturale per dati visivi continui.", 72, 596, 1010, 44, { size: 22, bold: true, color: C.ink });
    addFooter(slide, 3);
    addSourceNotes(slide, 3);
  }

  // 4 — diffusion process
  {
    const slide = presentation.slides.add();
    slide.background.fill = C.paper;
    addHeader(slide, "DIFFUSION", "La diffusion è un percorso, non un singolo gesto", "Si parte dal rumore e lo si ripulisce, guidati dal prompt.");
    const stages = [
      ["t = 1", "RUMORE", "nessuna struttura", C.navy],
      ["t = 0,7", "FORME", "composizione", C.blue],
      ["t = 0,3", "DETTAGLI", "soggetti e luce", C.green],
      ["t = 0", "IMMAGINE", "pixel finali", C.orange],
    ];
    const startX = 72;
    stages.forEach(([time, label, desc, color], index) => {
      const x = startX + index * 286;
      addRect(slide, x, 282, 204, 204, color, { geometry: "roundRect", radius: 24, shadow: "shadow-sm" });
      addText(slide, time, x + 20, 304, 120, 20, { size: 12, bold: true, color: C.white });
      addText(slide, label, x + 20, 354, 170, 30, { size: 24, bold: true, color: C.white });
      addText(slide, desc, x + 20, 412, 160, 30, { size: 14, color: C.white });
      if (index < stages.length - 1) addArrow(slide, x + 214, 374, 46, 20, C.blue);
    });
    addRect(slide, 72, 546, 10, 10, C.orange, { geometry: "ellipse" });
    addText(slide, "Il prompt non “disegna” direttamente: condiziona ogni passo di denoising verso una soluzione coerente.", 100, 536, 1000, 38, { size: 24, bold: true, color: C.ink });
    addFooter(slide, 4);
    addSourceNotes(slide, 4);
  }

  // 5 — text-to-image pipeline
  {
    const slide = presentation.slides.add();
    slide.background.fill = C.paper;
    addHeader(slide, "PIPELINE", "Un sistema text-to-image è una catena di componenti", "Ogni blocco risolve un problema diverso: linguaggio, calcolo, immagine.");
    const prompt = addNode(slide, 72, 290, 200, 126, "PROMPT", "“Un gatto samurai\na inchiostro”", C.blue);
    const encoder = addNode(slide, 316, 290, 200, 126, "TEXT ENCODER", "parole → vettori", C.green);
    const denoiser = addNode(slide, 560, 260, 340, 186, "DENOISER + SCHEDULER", "latent rumoroso\n→ latent pulito\n(ripetuto per N passi)", C.orange);
    const decoder = addNode(slide, 944, 290, 200, 126, "VAE DECODER", "latent → pixel", C.blue);
    [
      [272, 342], [516, 342], [900, 342],
    ].forEach(([x, y]) => addArrow(slide, x, y, 30, 16, C.blue));
    addDot(slide, 683, 472, 14, C.orange);
    addText(slide, "LATENT", 706, 465, 110, 20, { size: 12, bold: true, color: C.orange });
    addText(slide, "Il denoiser è il motore visivo: guarda il latent e il significato del prompt, poi stima cosa rimuovere.", 72, 534, 1000, 46, { size: 23, bold: true, color: C.ink });
    addFooter(slide, 5);
    addSourceNotes(slide, 5);
  }

  // 6 — latent space
  {
    const slide = presentation.slides.add();
    slide.background.fill = C.navy;
    addRect(slide, 72, 58, 34, 4, C.orange);
    addText(slide, "EFFICIENZA", 120, 48, 240, 20, { size: 12, bold: true, color: C.orange });
    addText(slide, "Il latent rende la diffusion praticabile", 72, 96, 930, 54, { size: 40, bold: true, color: C.white });
    addText(slide, "Il modello non lavora sui pixel finali per la maggior parte del tempo.", 72, 160, 820, 30, { size: 18, color: "#BDE6F4" });
    addRect(slide, 100, 260, 230, 230, C.blue, { geometry: "roundRect", radius: 18 });
    addText(slide, "PIXEL", 126, 282, 150, 22, { size: 14, bold: true, color: C.white });
    addText(slide, "1024 × 1024\nimmagine", 126, 342, 170, 66, { size: 28, bold: true, color: C.white });
    addArrow(slide, 356, 354, 100, 34, C.orange);
    addText(slide, "VAE encoder", 350, 420, 120, 18, { size: 12, bold: true, color: C.orange, align: "center" });
    addRect(slide, 504, 310, 126, 126, C.green, { geometry: "roundRect", radius: 18 });
    addText(slide, "LATENT", 520, 334, 100, 18, { size: 12, bold: true, color: C.white, align: "center" });
    addText(slide, "spazio\ncompresso", 518, 368, 100, 46, { size: 18, bold: true, color: C.white, align: "center" });
    addArrow(slide, 670, 354, 100, 34, C.orange);
    addText(slide, "VAE decoder", 665, 420, 120, 18, { size: 12, bold: true, color: C.orange, align: "center" });
    addRect(slide, 812, 260, 260, 230, C.navy2, { geometry: "roundRect", radius: 18, line: { style: "solid", fill: C.blue, width: 2 } });
    addText(slide, "OUTPUT", 840, 282, 150, 22, { size: 14, bold: true, color: C.blue });
    addText(slide, "immagine\nvisibile", 840, 342, 170, 66, { size: 28, bold: true, color: C.white });
    addText(slide, "Meno dimensioni da aggiornare = meno calcolo e VRAM, senza rinunciare alla risoluzione finale.", 72, 558, 1030, 44, { size: 22, bold: true, color: "#E7F8FF" });
    addFooter(slide, 6);
    addSourceNotes(slide, 6);
  }

  // 7 — control mechanisms
  {
    const slide = presentation.slides.add();
    slide.background.fill = C.paper;
    addHeader(slide, "CONTROLLO", "Non solo prompt: i segnali rendono l’output modificabile", "La stessa generazione può essere guidata da immagini, maschere, pose e riferimenti.");
    const core = addRect(slide, 497, 302, 286, 126, C.navy, { geometry: "roundRect", radius: 63 });
    addText(slide, "GENERAZIONE\nCONDIZIONATA", 520, 330, 240, 54, { size: 22, bold: true, color: C.white, align: "center" });
    const entries = [
      ["img2img", "conserva una base", 92, 274, C.blue],
      ["inpainting", "cambia una zona", 92, 444, C.orange],
      ["ControlNet", "impone struttura", 886, 274, C.green],
      ["IP-Adapter", "porta un riferimento", 886, 444, C.blue],
    ];
    entries.forEach(([label, desc, x, y, color]) => {
      addRect(slide, x, y, 250, 100, C.white, { geometry: "roundRect", radius: 18, line: { style: "solid", fill: color, width: 2 } });
      addText(slide, label, x + 20, y + 18, 180, 22, { size: 18, bold: true, color });
      addText(slide, desc, x + 20, y + 52, 200, 18, { size: 14, color: C.muted });
      addArrow(slide, x < 500 ? x + 258 : x - 52, y + 41, 38, 16, color);
    });
    addText(slide, "Il controllo non sostituisce la creatività: rende il processo ripetibile e più vicino all’intenzione dell’utente.", 72, 584, 1050, 38, { size: 22, bold: true, color: C.ink });
    addFooter(slide, 7);
    addSourceNotes(slide, 7);
  }

  // 8 — video over time
  {
    const slide = presentation.slides.add();
    slide.background.fill = C.paper;
    addHeader(slide, "VIDEO", "Per il video serve coerenza lungo il tempo", "Ogni frame deve essere plausibile; la sequenza intera deve sembrare la stessa scena.");
    const frameX = [88, 314, 540, 766, 992];
    frameX.forEach((x, index) => {
      addRect(slide, x, 288, 160, 136, C.white, { geometry: "roundRect", radius: 14, line: { style: "solid", fill: C.blue, width: 2 } });
      addLine(slide, x + 22, 389, 116, C.ghost, 2);
      addDot(slide, x + 36 + index * 11, 340, 26, C.green);
      addText(slide, `t${index}`, x + 20, 442, 40, 18, { size: 12, bold: true, color: C.blue });
      if (index < frameX.length - 1) addArrow(slide, x + 170, 350, 40, 15, C.orange);
    });
    addText(slide, "Temporal attention", 72, 522, 240, 24, { size: 16, bold: true, color: C.orange });
    addText(slide, "Collega ciò che cambia e ciò che deve restare uguale: soggetti, luce, stile e movimento.", 72, 554, 1000, 38, { size: 25, bold: true, color: C.ink });
    addFooter(slide, 8);
    addSourceNotes(slide, 8);
  }

  // 9 — model families
  {
    const slide = presentation.slides.add();
    slide.background.fill = C.navy;
    addRect(slide, 72, 58, 34, 4, C.blue);
    addText(slide, "FAMIGLIE DI MODELLI", 120, 48, 260, 20, { size: 12, bold: true, color: C.blue });
    addText(slide, "Diffusion, autoregressivo e unified: non sono sinonimi", 72, 96, 1050, 54, { size: 38, bold: true, color: C.white });
    const lanes = [
      ["AUTOREGRESSIVO", "token → token → token", "sequenze discrete", C.blue],
      ["DIFFUSION", "rumore → denoising → immagine", "spazi continui / latent", C.green],
      ["UNIFIED", "testo + immagini nello stesso sistema", "integrazione multimodale", C.orange],
    ];
    lanes.forEach(([label, flow, caption, color], index) => {
      const y = 228 + index * 116;
      addRect(slide, 72, y, 12, 78, color, { geometry: "roundRect", radius: 6 });
      addText(slide, label, 110, y + 4, 230, 20, { size: 15, bold: true, color });
      addText(slide, flow, 365, y, 540, 32, { size: 25, bold: true, color: C.white });
      addText(slide, caption, 365, y + 40, 400, 20, { size: 14, color: "#A9D7E9" });
      addLine(slide, 72, y + 97, 1064, "#245066", 1);
    });
    addText(slide, "Per una prima scelta pratica: testo → autoregressivo; immagini/video → diffusion; esperienze integrate → unified.", 72, 602, 1060, 36, { size: 21, bold: true, color: C.white });
    addFooter(slide, 9);
    addSourceNotes(slide, 9);
  }

  // 10 — agent decision tree
  {
    const slide = presentation.slides.add();
    slide.background.fill = C.paper;
    addHeader(slide, "SCELTA", "L’agente sceglie il modello in base al compito", "Non esiste un “migliore” assoluto: conta il vincolo dominante.");
    addText(slide, "Che cosa conta di più?", 72, 250, 350, 30, { size: 22, bold: true, color: C.ink });
    const goals = [
      ["RAPIDITÀ", "bozza o anteprima", 72, C.blue, "cloud o modello distillato"],
      ["CONTROLLO", "privacy + riproducibilità", 435, C.green, "locale + seed fissato"],
      ["VIDEO", "durata + VRAM", 798, C.orange, "cloud o GPU potente"],
    ];
    goals.forEach(([goal, detail, x, color, choice]) => {
      addRect(slide, x, 312, 300, 122, C.white, { geometry: "roundRect", radius: 18, line: { style: "solid", fill: color, width: 2 }, shadow: "shadow-sm" });
      addText(slide, goal, x + 24, 334, 220, 22, { size: 17, bold: true, color });
      addText(slide, detail, x + 24, 368, 240, 18, { size: 14, color: C.muted });
      addArrow(slide, x + 116, 454, 70, 18, color);
      addText(slide, choice, x + 8, 500, 284, 36, { size: 18, bold: true, color: C.ink, align: "center" });
    });
    addText(slide, "Un workflow robusto esplicita sempre formato, qualità desiderata, budget di latenza e livello di controllo richiesto.", 72, 590, 1060, 38, { size: 21, bold: true, color: C.ink });
    addFooter(slide, 10);
    addSourceNotes(slide, 10);
  }

  // 11 — trade-offs
  {
    const slide = presentation.slides.add();
    slide.background.fill = C.paper;
    addHeader(slide, "TRADE-OFF", "Qualità, latenza e controllo si muovono insieme", "Ogni scelta tecnica sposta l’equilibrio: non è un dettaglio d’implementazione.");
    addDot(slide, 222, 320, 180, C.blue);
    addDot(slide, 520, 320, 180, C.green);
    addDot(slide, 818, 320, 180, C.orange);
    addText(slide, "QUALITÀ", 230, 368, 164, 22, { size: 18, bold: true, color: C.white, align: "center" });
    addText(slide, "LATENZA", 528, 368, 164, 22, { size: 18, bold: true, color: C.white, align: "center" });
    addText(slide, "CONTROLLO", 826, 368, 164, 22, { size: 18, bold: true, color: C.white, align: "center" });
    addText(slide, "più passi\npiù dettaglio", 230, 402, 164, 44, { size: 14, color: C.white, align: "center" });
    addText(slide, "più passi\npiù attesa", 528, 402, 164, 44, { size: 14, color: C.white, align: "center" });
    addText(slide, "seed, maschere\ne riferimenti", 826, 402, 164, 44, { size: 14, color: C.white, align: "center" });
    addText(slide, "La competenza dell’agente è rendere esplicito questo compromesso prima di generare.", 72, 568, 1050, 38, { size: 24, bold: true, color: C.ink });
    addFooter(slide, 11);
    addSourceNotes(slide, 11);
  }

  // 12 — close
  {
    const slide = presentation.slides.add();
    slide.background.fill = C.paper;
    addRect(slide, 72, 58, 34, 4, C.orange);
    addText(slide, "IN PRATICA", 120, 48, 220, 20, { size: 12, bold: true, color: C.orange });
    addText(slide, "La domanda giusta non è\n“quale modello è migliore?”", 72, 118, 810, 110, { size: 46, bold: true, color: C.ink });
    addText(slide, "È: quale combinazione di modello, controllo e budget\nrisolve il compito dell’utente?", 72, 262, 830, 68, { size: 25, bold: true, color: C.green });
    const steps = [
      ["01", "Definisci il risultato", C.blue],
      ["02", "Scegli il workflow", C.green],
      ["03", "Verifica l’output", C.orange],
    ];
    steps.forEach(([number, label, color], index) => {
      const x = 72 + index * 366;
      addText(slide, number, x, 420, 78, 50, { size: 38, bold: true, color });
      addLine(slide, x + 96, 446, 190, color, 3);
      addText(slide, label, x, 490, 300, 26, { size: 19, bold: true, color: C.ink });
    });
    addText(slide, "Capire la pipeline rende le richieste più realistiche e le scelte dell’agente più affidabili.", 72, 592, 1020, 34, { size: 23, bold: true, color: C.ink });
    addFooter(slide, 12);
    addSourceNotes(slide, 12);
  }

  for (const [index, slide] of presentation.slides.items.entries()) {
    const stem = `slide-${String(index + 1).padStart(2, "0")}`;
    await saveBlob(path.join(RENDER_DIR, `${stem}.png`), await presentation.export({ slide, format: "png", scale: 1 }));
    await saveBlob(path.join(LAYOUT_DIR, `${stem}.layout.json`), await slide.export({ format: "layout" }));
  }

  const inspect = await presentation.inspect({ kind: "slide,textbox,shape,image,notes", maxChars: 60000 });
  await fs.writeFile(path.join(WORK, "final-inspect.ndjson"), inspect.ndjson, "utf8");
  const pptx = await PresentationFile.exportPptx(presentation);
  await pptx.save(OUTPUT);
  console.log(OUTPUT);
}

main().catch((error) => {
  console.error(error.stack || error.message || String(error));
  process.exit(1);
});
