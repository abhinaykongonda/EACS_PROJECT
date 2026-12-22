const express = require('express');
const router = express.Router();
const alertController = require('../controllers/alertController');
const { authenticate, authorize } = require('../middleware/auth');

router.use(authenticate);

// Police only endpoints
router.get('/my', authorize('police'), alertController.getMyAlerts);
router.get('/history', authorize('police'), alertController.getMyHistory);
router.put('/:id/acknowledge', authorize('police'), alertController.acknowledgeAlert);
router.put('/:id/clear', authorize('police'), alertController.clearAlert);

// Admin queries
router.get('/', authorize('admin'), alertController.getAll);

module.exports = router;
