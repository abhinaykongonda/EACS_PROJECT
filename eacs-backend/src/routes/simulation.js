const express = require('express');
const router = express.Router();

const simulationController = require('../controllers/simulationController');

// These endpoints use the dedicated EACS simulation key.
// Do not expose this key in frontend code.

router.get(
  '/bootstrap',
  simulationController.bootstrap
);

router.post(
  '/location',
  simulationController.updateLocation
);

router.get(
  '/status',
  simulationController.status
);

router.post(
  '/finish',
  simulationController.finish
);

module.exports = router;