const Notification = require('../models/Notification');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/apiResponse');
const { parsePagination } = require('../utils/validators');
const { getSocketServer, getUserRoom } = require('../config/socket');

/**
 * GET /api/notifications
 * Authenticated: List notifications for the logged-in user with unread count.
 */
const getNotifications = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 25, maxLimit: 100 });
  const filter = { recipient: req.user._id };

  if (req.query.unreadOnly === 'true') {
    filter.isRead = false;
  }

  const [notifications, total, unreadCount] = await Promise.all([
    Notification.find(filter)
      .populate('incident', 'title status category priority location')
      .populate('actor', 'name role')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Notification.countDocuments(filter),
    Notification.countDocuments({ recipient: req.user._id, isRead: false }),
  ]);

  return sendSuccess(res, {
    message: 'Notifications retrieved successfully',
    data: { notifications },
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
      unreadCount,
    },
  });
});

/**
 * PATCH /api/notifications/:id/read
 * Authenticated: Mark a specific notification owned by the user as read.
 */
const markNotificationAsRead = asyncHandler(async (req, res) => {
  const notification = await Notification.findById(req.params.id);
  if (!notification) {
    throw new AppError('Notification not found', 404);
  }

  if (!notification.recipient.equals(req.user._id)) {
    throw new AppError('You are not authorized to update this notification', 403);
  }

  if (!notification.isRead) {
    notification.isRead = true;
    notification.readAt = new Date();
    await notification.save();
  }

  const unreadCount = await Notification.countDocuments({
    recipient: req.user._id,
    isRead: false,
  });

  const io = req.app?.get('io') || getSocketServer();
  if (io) {
    io.to(getUserRoom(req.user._id)).emit('notification:read', {
      notificationId: String(notification._id),
      unreadCount,
    });
  }

  return sendSuccess(res, {
    message: 'Notification marked as read',
    data: { notification },
    meta: { unreadCount },
  });
});

/**
 * PATCH /api/notifications/read-all
 * Authenticated: Mark all unread notifications for the user as read.
 */
const markAllNotificationsAsRead = asyncHandler(async (req, res) => {
  const now = new Date();
  const result = await Notification.updateMany(
    { recipient: req.user._id, isRead: false },
    { $set: { isRead: true, readAt: now } }
  );

  const io = req.app?.get('io') || getSocketServer();
  if (io) {
    io.to(getUserRoom(req.user._id)).emit('notification:read-all', {
      unreadCount: 0,
    });
  }

  return sendSuccess(res, {
    message: 'All notifications marked as read',
    data: { updatedCount: result.modifiedCount || 0 },
    meta: { unreadCount: 0 },
  });
});

/**
 * DELETE /api/notifications/:id
 * Authenticated: Delete a specific notification owned by the user.
 */
const deleteNotification = asyncHandler(async (req, res) => {
  const notification = await Notification.findById(req.params.id);
  if (!notification) {
    throw new AppError('Notification not found', 404);
  }

  if (!notification.recipient.equals(req.user._id)) {
    throw new AppError('You are not authorized to delete this notification', 403);
  }

  await notification.deleteOne();

  const unreadCount = await Notification.countDocuments({
    recipient: req.user._id,
    isRead: false,
  });

  const io = req.app?.get('io') || getSocketServer();
  if (io) {
    io.to(getUserRoom(req.user._id)).emit('notification:deleted', {
      notificationId: String(notification._id),
      unreadCount,
    });
  }

  return sendSuccess(res, {
    message: 'Notification deleted successfully',
    meta: { unreadCount },
  });
});

module.exports = {
  getNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  deleteNotification,
};
