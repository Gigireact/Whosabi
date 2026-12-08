const express = require("express");
const router = express.Router();

const {
  createService,
  getMyServices,
  updateService,
  deleteService,
  getPublicServices,
  getPublicService,
} = require("../controllers/service.controllers");
const { protect } = require("../middlewares/auth");

router.post("/", protect, createService);
router.get("/my-services", protect, getMyServices);
router.patch("/:serviceId", protect, updateService);
router.delete("/:serviceId", protect, deleteService);
router.get("/", getPublicServices);
router.get("/:serviceId", getPublicService);

module.exports = router;
