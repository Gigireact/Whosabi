
const fs = require("fs");
const extractIdentityText = require("./src/helpers/extractIdentityText");

const testOCR = async () => {
  try {
    const image = fs.readFileSync("./test-document.jpeg");

    const result = await extractIdentityText(image);

    console.log("OCR TEST RESULT:", result);
  } catch (error) {
    console.error("OCR test failed:", error.message);
  }
};

testOCR();
