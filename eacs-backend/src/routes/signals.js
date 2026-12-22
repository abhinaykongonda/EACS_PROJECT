const express = require('express');
const router = express.Router();
const signalController = require('../controllers/signalController');
const { authenticate, authorize } = require('../middleware/auth');

router.use(authenticate);

// Public to authenticated users (Driver / Police / Admin)
router.get('/nearby', signalController.getNearby);
router.get('/', signalController.getAll);

// Admin only management
router.post('/', authorize('admin'), signalController.create);
router.put('/:id/assign', authorize('admin'), signalController.assignCop);

module.exports = router;
