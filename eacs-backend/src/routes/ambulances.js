const express = require('express');
const router = express.Router();
const ambulanceController = require('../controllers/ambulanceController');
const { authenticate, authorize } = require('../middleware/auth');

router.use(authenticate);

// Admin only
router.get('/', authorize('admin'), ambulanceController.getAll);
router.post('/', authorize('admin'), ambulanceController.create);

// Driver only: telemetry stream
router.post(
  '/:id/location',
  authorize('driver'),
  ambulanceController.updateLocation
);

// Authenticated users
router.get('/:id/active-emergency', authorize('police', 'admin'), ambulanceController.getActiveEmergency);
router.get('/:id', ambulanceController.getById);
router.get('/:id/location', ambulanceController.getLocation);
router.put(
  '/:id/status',
  authorize('driver', 'admin'),
  ambulanceController.updateStatus
);

module.exports = router;