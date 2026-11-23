// Catches every error in the app and sends a JSON response.
const errorHandler = (err, req, res, next) => {
  console.error(err);

  // Mongoose: invalid id format
  if (err.name === 'CastError') {
    return res.status(400).json({ message: 'Invalid id' });
  }

  // Mongoose: required field missing, wrong type, etc.
  if (err.name === 'ValidationError') {
    return res.status(400).json({ message: err.message });
  }

  // MongoDB: duplicate unique field (e.g. email already exists)
  if (err.code === 11000) {
    return res.status(409).json({ message: 'Already exists' });
  }

  res.status(err.status || 500).json({ message: err.message || 'Server error' });
};

export default errorHandler;
