const express = require('express');
const router = express.Router();

const emergencyController = require('../controllers/emergencyController');
const { authenticate, authorize } = require('../middleware/auth');

router.use(authenticate);

// Driver starts an SOS emergency.
router.post(
  '/sos',
  authorize('driver'),
  emergencyController.triggerSOS
);

// Driver manually notifies the next traffic signal.
// URL: POST /api/emergencies/:id/notify-signal
router.post(
  '/:id/notify-signal',
  authorize('driver'),
  emergencyController.notifyNextSignal
);

// Admin endpoints.
router.get(
  '/stats',
  authorize('admin'),
  emergencyController.getStats
);

router.get(
  '/',
  authorize('admin'),
  emergencyController.getAll
);

// Retrieve an emergency and its signal history.
router.get(
  '/:id',
  emergencyController.getById
);

// Complete an emergency.
router.put(
  '/:id/complete',
  authorize('driver', 'admin'),
  emergencyController.completeEmergency
);

module.exports = router;