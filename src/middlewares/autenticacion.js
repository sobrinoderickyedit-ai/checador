const pool = require('../../basedatos');

async function verificarAdmin(req, res, next) {
    const usuario = req.headers['x-admin-usuario'];
    const contrasena = req.headers['x-admin-password'];
    
    

    if (!usuario || !contrasena) {
        return res.status(401).json({ mensaje: 'No autorizado' });
    }

    try {
        const resultado = await pool.query(
            'SELECT id FROM administradores WHERE usuario = $1 AND contrasena = $2',
            [usuario, contrasena]
        );

        if (resultado.rows.length === 0) {
            return res.status(401).json({ mensaje: 'Usuario o contraseña incorrectos' });
        }

        next();
    } catch (error) {
        console.error('Error en autenticación:', error);
        res.status(500).json({ mensaje: 'Error en el servidor' });
    }
}

module.exports = verificarAdmin;
