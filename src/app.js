import express from 'express';
import cors from 'cors';
import userRoutes from './routes/user.routes.js';
import errorHandler from './middlewares/errorHandler.js';

const app = express();

// Middlewares
app.use(cors({ origin: process.env.CLIENT_URL }));
app.use(express.json());

// Routes
app.get('/', (req, res) => res.send('API is running'));
app.use('/api/users', userRoutes);

// Unknown route
app.use((req, res) => res.status(404).json({ message: 'Route not found' }));

// Error handler (always last)
app.use(errorHandler);

export default app;
