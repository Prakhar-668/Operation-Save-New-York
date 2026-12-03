const express = require('express');
const notificationController = require('../controllers/notificationController');
const { isAuthenticated } = require('../middleware/authMiddleware');
const { validateObjectId } = require('../middleware/validateMiddleware');

const router = express.Router();

router.use(isAuthenticated);

router.get('/', notificationController.getNotifications);
router.patch('/read-all', notificationController.markAllNotificationsAsRead);
router.patch('/:id/read', validateObjectId('id'), notificationController.markNotificationAsRead);
router.delete('/:id', validateObjectId('id'), notificationController.deleteNotification);

module.exports = router;
