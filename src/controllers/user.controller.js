import User from '../models/user.model.js';

// Express 5 sends any error thrown here to errorHandler automatically,
// so we don't need try/catch in every function.

// GET /api/users
export const getUsers = async (req, res) => {
  const users = await User.find();
  res.json(users);
};

// GET /api/users/:id
export const getUserById = async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) {
    return res.status(404).json({ message: 'User not found' });
  }
  res.json(user);
};

// POST /api/users
export const createUser = async (req, res) => {
  const user = await User.create(req.body);
  res.status(201).json(user);
};

// PUT /api/users/:id
export const updateUser = async (req, res) => {
  const user = await User.findByIdAndUpdate(req.params.id, req.body, {
    new: true, // return the updated user
    runValidators: true,
  });
  if (!user) {
    return res.status(404).json({ message: 'User not found' });
  }
  res.json(user);
};

// DELETE /api/users/:id
export const deleteUser = async (req, res) => {
  const user = await User.findByIdAndDelete(req.params.id);
  if (!user) {
    return res.status(404).json({ message: 'User not found' });
  }
  res.json({ message: 'User deleted' });
};
