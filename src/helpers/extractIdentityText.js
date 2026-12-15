
const { createWorker } = require("tesseract.js");
const sharp = require("sharp");

// Normalize a possible person's name.
const normalizeName = (value) => {
  if (!value || typeof value !== "string") return null;

  const cleaned = value
    .replace(/[^a-zA-Z\s'-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const words = cleaned.split(" ").filter(Boolean);

  if (
    cleaned.length < 3 ||
    cleaned.length > 100 ||
    words.length < 2 ||
    words.length > 5
  ) {
    return null;
  }

  return cleaned;
};

// Common identity-document name labels.
const namePatterns = [
  {
    key: "fullName",
    regex: /^(?:full\s*name|complete\s*name|name\s*of\s*(?:holder|bearer|applicant)|holder'?s?\s*name|bearer'?s?\s*name|applicant'?s?\s*name|name)\s*[:\-]?\s*(.*)$/i,
  },
  {
    key: "surname",
    regex: /^(?:surname|sur\s*name|last\s*name|family\s*name)\s*[:\-]?\s*(.*)$/i,
  },
  {
    key: "givenNames",
    regex: /^(?:given\s*names?|first\s*names?)\s*[:\-]?\s*(.*)$/i,
  },
  {
    key: "firstName",
    regex: /^(?:first\s*name|given\s*name)\s*[:\-]?\s*(.*)$/i,
  },
  {
    key: "middleName",
    regex: /^middle\s*names?\s*[:\-]?\s*(.*)$/i,
  },
];

// Extract values associated with recognized name labels.
const extractNameFromText = (text) => {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const fields = {};

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    for (const item of namePatterns) {
      const match = line.match(item.regex);

      if (!match) continue;

      let value = normalizeName(match[1]);

      // Check the following line when the label has no inline value.
      if (!value && lines[i + 1]) {
        value = normalizeName(lines[i + 1]);
      }

      if (value && !fields[item.key]) {
        fields[item.key] = value;
      }

      break;
    }
  }

  if (fields.fullName) {
    return fields.fullName;
  }

  const givenNames =
    fields.givenNames ||
    [fields.firstName, fields.middleName]
      .filter(Boolean)
      .join(" ");

  if (givenNames && fields.surname) {
    return `${givenNames} ${fields.surname}`;
  }

  return null;
};

// Improve image quality before OCR.
const preprocessImage = async (fileBuffer) => {
  return sharp(fileBuffer)
    .rotate()
    .resize({
      width: 2200,
      withoutEnlargement: true,
    })
    .grayscale()
    .normalize()
    .sharpen()
    .png()
    .toBuffer();
};

const extractIdentityText = async (fileBuffer) => {
  let worker;

  try {
    const enhancedImage = await preprocessImage(fileBuffer);

    worker = await createWorker("eng");

    const imageVariants = [
      fileBuffer,
      enhancedImage,
    ];

    const pageSegmentationModes = [
      "6",
      "11",
      "4",
    ];

    let bestName = null;
    let bestConfidence = null;

    for (const image of imageVariants) {
      for (const mode of pageSegmentationModes) {
        await worker.setParameters({
          tessedit_pageseg_mode: mode,
          preserve_interword_spaces: "1",
        });

        const result = await worker.recognize(image);

        console.log("OCR RESULT:", result.data.text);
console.log("OCR CONFIDENCE:", result.data.confidence);

        const text = result.data.text || "";
        const confidence = result.data.confidence ?? null;

        const extractedName = extractNameFromText(text);

        if (
          extractedName &&
          (
            bestName === null ||
            (confidence ?? 0) > (bestConfidence ?? 0)
          )
        ) {
          bestName = extractedName;
          bestConfidence = confidence;
        }
      }
    }

    const status =
      bestName &&
      bestConfidence !== null &&
      bestConfidence >= 60
        ? "completed"
        : "needs_manual_review";

    return {
      extractedName: bestName,
      confidence: bestConfidence,
      status,
    };
  } catch (error) {
    console.error("Identity OCR error:", error.message);

    return {
      extractedName: null,
      confidence: null,
      status: "failed",
    };
  } finally {
    if (worker) {
      await worker.terminate();
    }
  }
};

module.exports = extractIdentityText;
