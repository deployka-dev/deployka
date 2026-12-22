const express = require('express');
const app = express();
app.get('/health', (req, res) => res.json({ status: 'ok' }));
const port = process.env.PORT || 8000;
app.listen(port, '0.0.0.0', () => console.log(`Listening on ${port}`));
