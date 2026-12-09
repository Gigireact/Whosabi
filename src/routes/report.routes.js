
const express = require("express");
const router = express.Router();

const { createReport } = require("../controllers/report.controllers");
const { protect } = require("../middlewares/auth");

// Only authenticated users can submit reports
router.post("/", protect, createReport);

module.exports = router;
