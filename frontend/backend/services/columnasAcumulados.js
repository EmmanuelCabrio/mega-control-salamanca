const XLSX = require("xlsx");

// ==================================================
// NOMBRES PERMITIDOS PARA CADA COLUMNA
// ==================================================

const nombres = {

  // ================================================
  // IDENTIFICADOR DEL VENDEDOR
  // ================================================

  idVendedor: [
    "NUMERO DE VENDEDOR",
    "NUMERO VENDEDOR",
    "ID VENDEDOR",
  ],

  negocio: [
    "NEGOCIO",
    "SERVICIO",
    "TIPO SERVICIO",
  ],

  canal: [
    "CANAL VENTA",
    "CANAL DE VENTA",
    "CANAL",
    "TIPO CANAL",
    "TIPOVENDEDOR'[CANAL]",
  ],

  promotor: [
    "NOMBRE VENDEDOR",
    "NOMBRE DEL VENDEDOR",
    "NOMBRE DE VENDEDOR",
    "NOMBRE PROMOTOR",
    "NOMBRE DEL PROMOTOR",
    "PROMOTOR",
    "VENDEDOR",
  ],

  supervisor: [
    "NOMBRE SUPERVISOR",
    "NOMBRE DEL SUPERVISOR",
    "SUPERVISOR",
  ],

  fecha: [
    "FECHA VENTA",
    "FECHA DE VENTA",
    "FECHA",
  ],

  fechaRx: [
    "FECHA VENTA",
    "FECHA DE VENTA",
    "FECHA RECUPERACION",
    "FECHA DE RECUPERACION",
    "FECHA RX",
    "FECHA",
  ],

};

// ==================================================
// NORMALIZAR ENCABEZADOS
// ==================================================

function normalizar(valor) {

  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[\s_.-]+/g, " ")
    .trim();

}

// ==================================================
// DETECTAR COLUMNAS AUTOMÁTICAMENTE
// ==================================================

function leerAcumulado(
  hoja,
  nombre,
  campos,
  opcionales = []
) {

  const filas =
    XLSX.utils.sheet_to_json(
      hoja,
      {
        header: 1,
        defval: "",
      }
    );

  let faltantes = campos;

  // Buscar encabezados en las primeras 25 filas.

  for (
    let i = 0;
    i < Math.min(25, filas.length);
    i++
  ) {

    const titulos =
      filas[i].map(normalizar);

    const indices = {};

    const repetidos = [];

    for (
      const campo of [
        ...campos,
        ...opcionales,
      ]
    ) {

      const titulo =
        nombres[campo].find(
          t => titulos.includes(t)
        );

      if (!titulo) {
        continue;
      }

      indices[campo] =
        titulos.indexOf(titulo);

      if (
        titulos.lastIndexOf(titulo) !==
        indices[campo]
      ) {

        repetidos.push(titulo);

      }

    }

    // Validar campos obligatorios.

    const ausentes =
      campos.filter(
        c => indices[c] === undefined
      );

    if (
      ausentes.length <
      faltantes.length
    ) {

      faltantes = ausentes;

    }

    if (ausentes.length) {
      continue;
    }

    // Evitar tomar columnas duplicadas.

    if (repetidos.length) {

      throw new Error(
        nombre +
        " — encabezados duplicados en fila " +
        (i + 1) +
        ": " +
        repetidos.join(", ")
      );

    }

    // Convertir las filas en registros.

    const columnas =
      Object.entries(indices);

    return filas
      .slice(i + 1)
      .map(fila => {

        const registro = {};

        for (
          const [campo, indice]
          of columnas
        ) {

          registro[campo] =
            fila[indice];

        }

        return registro;

      });

  }

  // Informar qué encabezados faltan.

  throw new Error(
    nombre +
    " — faltan encabezados: " +
    faltantes
      .map(c => nombres[c][0])
      .join(", ")
  );

}

// ==================================================
// EXPORTAR
// ==================================================

module.exports = {
  leerAcumulado,
};
