const express = require('express');
const router = express.Router();
const pool = require('../../basedatos');
const verificarAdmin = require('../middlewares/autenticacion');

// ─── CHECADOR (público) ───────────────────────────────────────────────────────
router.post('/registrar', async (req, res) => {
    const { numero_empleado, tipo } = req.body;

    if (!numero_empleado || !tipo) {
        return res.status(400).json({ mensaje: 'Número de empleado y tipo son requeridos' });
    }

    const tiposValidos = ['entrada', 'salida_break', 'regreso_break', 'salida'];
    if (!tiposValidos.includes(tipo)) {
        return res.status(400).json({ mensaje: 'Tipo de registro no válido' });
    }

    try {
        const operador = await pool.query(
            'SELECT nombre FROM operadores WHERE numero_empleado = $1',
            [numero_empleado]
        );

        if (operador.rows.length === 0) {
            return res.status(404).json({ mensaje: 'Número de empleado no encontrado' });
        }

        // Obtener registros del día actual para este operador
        const hoy = await pool.query(`
            SELECT tipo FROM registros
            WHERE numero_empleado = $1
            AND DATE(fecha_hora) = CURRENT_DATE
            ORDER BY fecha_hora ASC
        `, [numero_empleado]);

        const registrosHoy = hoy.rows.map(r => r.tipo);
        const tieneEntrada = registrosHoy.includes('entrada');
        const tieneSalidaBreak = registrosHoy.includes('salida_break');
        const tieneRegresoBreak = registrosHoy.includes('regreso_break');
        const tieneSalida = registrosHoy.includes('salida');

        // Validaciones de orden
        if (tipo === 'entrada' && tieneEntrada) {
            return res.status(400).json({ mensaje: 'Ya registraste tu entrada de turno el día de hoy' });
        }

        if (tipo === 'salida_break' && !tieneEntrada) {
            return res.status(400).json({ mensaje: 'Debes registrar tu entrada de turno primero' });
        }

        if (tipo === 'salida_break' && tieneSalidaBreak && !tieneRegresoBreak) {
            return res.status(400).json({ mensaje: 'Ya registraste salida a break, debes registrar regreso de break primero' });
        }

        if (tipo === 'regreso_break' && !tieneSalidaBreak) {
            return res.status(400).json({ mensaje: 'Debes registrar salida a break primero' });
        }

        if (tipo === 'regreso_break' && tieneRegresoBreak) {
            return res.status(400).json({ mensaje: 'Ya registraste tu regreso de break el día de hoy' });
        }

        if (tipo === 'salida' && !tieneEntrada) {
            return res.status(400).json({ mensaje: 'Debes registrar tu entrada de turno primero' });
        }

        if (tipo === 'salida' && tieneSalida) {
            return res.status(400).json({ mensaje: 'Ya registraste tu salida de turno.' });
        }

        await pool.query(
            'INSERT INTO registros (numero_empleado, tipo) VALUES ($1, $2)',
            [numero_empleado, tipo]
        );

        res.status(201).json({ mensaje: 'Registro guardado', nombre: operador.rows[0].nombre });
    } catch (error) {
        console.error('Error al registrar:', error);
        res.status(500).json({ mensaje: 'Error en el servidor' });
    }
});

// ─── REGISTROS AGRUPADOS (admin) ──────────────────────────────────────────────
router.get('/admin/registros', verificarAdmin, async (req, res) => {
    const { fecha, fecha_desde, fecha_hasta, numero_empleado } = req.query;

    try {
        let condiciones = 'WHERE 1=1';
        const valores = [];

        if (fecha) {
            valores.push(fecha);
            condiciones += ` AND DATE(r.fecha_hora) = $${valores.length}`;
        }
        if (fecha_desde) {
            valores.push(fecha_desde);
            condiciones += ` AND DATE(r.fecha_hora) >= $${valores.length}`;
        }
        if (fecha_hasta) {
            valores.push(fecha_hasta);
            condiciones += ` AND DATE(r.fecha_hora) <= $${valores.length}`;
        }
        if (numero_empleado) {
            valores.push(numero_empleado);
            condiciones += ` AND r.numero_empleado = $${valores.length}`;
        }

        const consulta = `
            SELECT
                DATE(r.fecha_hora) AS fecha,
                r.numero_empleado,
                o.nombre,
                TO_CHAR(MIN(CASE WHEN r.tipo = 'entrada' THEN r.fecha_hora END), 'HH24:MI') AS entrada,
                TO_CHAR(MIN(CASE WHEN r.tipo = 'salida_break' THEN r.fecha_hora END), 'HH24:MI') AS salida_break,
                TO_CHAR(MIN(CASE WHEN r.tipo = 'regreso_break' THEN r.fecha_hora END), 'HH24:MI') AS regreso_break,
                TO_CHAR(MAX(CASE WHEN r.tipo = 'salida' THEN r.fecha_hora END), 'HH24:MI') AS salida
            FROM registros r
            JOIN operadores o ON r.numero_empleado = o.numero_empleado
            ${condiciones}
            GROUP BY DATE(r.fecha_hora), r.numero_empleado, o.nombre
            ORDER BY fecha DESC, o.nombre ASC
        `;

        const resultado = await pool.query(consulta, valores);
        res.json(resultado.rows);
    } catch (error) {
        console.error('Error al obtener registros:', error);
        res.status(500).json({ mensaje: 'Error en el servidor' });
    }
});

// ─── OPERADORES (admin) ───────────────────────────────────────────────────────
router.get('/admin/operadores', verificarAdmin, async (req, res) => {
    try {
        const resultado = await pool.query('SELECT * FROM operadores ORDER BY nombre ASC');
        res.json(resultado.rows);
    } catch (error) {
        console.error('Error al obtener operadores:', error);
        res.status(500).json({ mensaje: 'Error en el servidor' });
    }
});

router.post('/admin/operadores', verificarAdmin, async (req, res) => {
    const { numero_empleado, nombre } = req.body;

    if (!numero_empleado || !nombre) {
        return res.status(400).json({ mensaje: 'Número de empleado y nombre son requeridos' });
    }

    try {
        await pool.query(
            'INSERT INTO operadores (numero_empleado, nombre) VALUES ($1, $2)',
            [numero_empleado.trim(), nombre.trim()]
        );
        res.status(201).json({ mensaje: 'Empleado agregado correctamente' });
    } catch (error) {
        if (error.code === '23505') {
            return res.status(400).json({ mensaje: 'El número de empleado ya existe' });
        }
        console.error('Error al agregar operador:', error);
        res.status(500).json({ mensaje: 'Error en el servidor' });
    }
});

router.put('/admin/operadores/:numero', verificarAdmin, async (req, res) => {
    const { numero } = req.params;
    const { nombre, numero_empleado_nuevo } = req.body;

    if (!nombre) {
        return res.status(400).json({ mensaje: 'El nombre es requerido' });
    }

    try {
        const nuevoNumero = numero_empleado_nuevo ? numero_empleado_nuevo.trim() : numero;

        if (nuevoNumero !== numero) {
            const existe = await pool.query(
                'SELECT id FROM operadores WHERE numero_empleado = $1',
                [nuevoNumero]
            );
            if (existe.rows.length > 0) {
                return res.status(400).json({ mensaje: 'Ese número de empleado ya existe' });
            }
        }

        const resultado = await pool.query(
            'UPDATE operadores SET nombre = $1, numero_empleado = $2 WHERE numero_empleado = $3',
            [nombre.trim(), nuevoNumero, numero]
        );

        if (resultado.rowCount === 0) {
            return res.status(404).json({ mensaje: 'Operador no encontrado' });
        }

        res.json({ mensaje: 'Empleado actualizado correctamente' });
    } catch (error) {
        console.error('Error al actualizar operador:', error.message);
        res.status(500).json({ mensaje: 'Error en el servidor' });
    }
});

router.delete('/admin/operadores/:numero', verificarAdmin, async (req, res) => {
    const { numero } = req.params;

    try {
        const resultado = await pool.query(
            'DELETE FROM operadores WHERE numero_empleado = $1',
            [numero]
        );

        if (resultado.rowCount === 0) {
            return res.status(404).json({ mensaje: 'Operador no encontrado' });
        }

        res.json({ mensaje: 'Operador eliminado correctamente' });
    } catch (error) {
        console.error('Error al eliminar operador:', error);
        res.status(500).json({ mensaje: 'Error en el servidor' });
    }
});

module.exports = router;
