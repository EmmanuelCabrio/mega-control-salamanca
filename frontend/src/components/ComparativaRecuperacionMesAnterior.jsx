import {
  useEffect,
  useState
} from "react";

import {
  fetchProtegido
} from "../services/authService";


// ==================================================
// FUNCIONES DE FORMATO
// ==================================================

const numero = (n) =>
  Number(n).toLocaleString("es-MX");


const signo = (n) =>
  (n > 0 ? "+" : "") + numero(n);


const clase = (n) =>
  n > 0
    ? "comparativa-rx-positivo"
    : n < 0
      ? "comparativa-rx-negativo"
      : "comparativa-rx-neutral";


// ==================================================
// CALCULAR VARIACIÓN PORCENTUAL
// ==================================================

function porcentaje(a, b) {

  if (!b) {
    return a ? "Nuevo" : "—";
  }

  const p = 100 * (a - b) / b;

  return (
    (p > 0 ? "+" : "") +
    p.toFixed(1) +
    "%"
  );

}


// ==================================================
// FILA REUTILIZABLE PARA COMPARATIVAS
// ==================================================

function Fila({
  nombre,
  actual,
  anterior,
  total = false
}) {

  const d = actual - anterior;

  const Celda = total ? "th" : "td";

  return (

    <tr>

      <Celda>
        {nombre}
      </Celda>

      <Celda>
        {numero(actual)}
      </Celda>

      <Celda>
        {numero(anterior)}
      </Celda>

      <Celda
        className={
          total ? "" : clase(d)
        }
      >
        {signo(d)}
      </Celda>

      <Celda
        className={
          total ? "" : clase(d)
        }
      >
        {porcentaje(actual, anterior)}
      </Celda>

    </tr>

  );

}


// ==================================================
// COMPONENTE PRINCIPAL
// ==================================================

export default function ComparativaRecuperacionMesAnterior() {

  const [datos, setDatos] =
    useState(null);

  const [error, setError] =
    useState("");

  const [intento, setIntento] =
    useState(0);


  // ================================================
  // CARGAR INFORMACIÓN DEL BACKEND
  // ================================================

  useEffect(() => {

    let activo = true;

    async function cargar() {

      try {

        const res =
          await fetchProtegido(
            "/api/recuperacion/comparativa-mes-anterior"
          );

        const json =
          await res.json();


        if (
          !res.ok ||
          !json.correcto
        ) {

          throw new Error(
            json.mensaje ||
            "No se pudo cargar la comparativa."
          );

        }


        if (activo) {

          setDatos(json);

        }

      } catch (e) {

        if (activo) {

          setError(
            e.message ||
            "Error al cargar las recuperaciones."
          );

        }

      }

    }

    cargar();

    return () => {

      activo = false;

    };

  }, [intento]);


  // ================================================
  // ESTADO DE ERROR
  // ================================================

  if (error) {

    return (

      <section
        className="comparativa-rx-estado comparativa-rx-error"
        role="alert"
      >

        <p>
          {error}
        </p>

        <button
          onClick={() => {

            setError("");

            setIntento(
              i => i + 1
            );

          }}
        >
          Reintentar
        </button>

      </section>

    );

  }


  // ================================================
  // ESTADO DE CARGA
  // ================================================

  if (!datos) {

    return (

      <section className="comparativa-rx-estado">

        Cargando recuperaciones…

      </section>

    );

  }


  // ================================================
  // INFORMACIÓN GENERAL
  // ================================================

  const mes =
    datos.mesActual.nombre;

  const previo =
    datos.mesAnterior.nombre;

  const {
    dia,
    anio
  } = datos.fechaCorte;


  // ================================================
  // TOTALES DEL CANAL RECUPERADOR
  // ================================================

  const a =
    Number(datos.totalActual);

  const b =
    Number(datos.totalAnteriorMismoDia);

  const d = a - b;


  // ================================================
  // RECUPERACIONES FUERA DE PLANTILLA
  // ================================================

  const fuera =
    Number(
      datos.fueraPlantilla?.actual ?? 0
    );

  const antes =
    Number(
      datos.fueraPlantilla?.anterior ?? 0
    );


  // ================================================
  // INTEGRANTES Y CANALES
  // ================================================

  const integrantes =
    datos.comparativaIntegrantes ?? [];

  const canales =
    datos.comparativaCanales ?? [];


  // ================================================
  // ENCABEZADO REUTILIZABLE DE TABLAS
  // ================================================

  function encabezado(titulo) {

    return (

      <thead>

        <tr>

          <th>
            {titulo}
          </th>

          <th>
            {mes}
          </th>

          <th>

            {previo}

            <small>
              Al día {dia}
            </small>

          </th>

          <th>
            Diferencia
          </th>

          <th>
            Variación
          </th>

        </tr>

      </thead>

    );

  }


  // ================================================
  // CONTENIDO PRINCIPAL
  // ================================================

  return (

    <section className="comparativa-rx">


      {/* ==========================================
          ENCABEZADO GENERAL
      ========================================== */}

      <div className="comparativa-rx-header">

        <div>

          <span>

            CORTE AL {dia} DE{" "}
            {mes.toUpperCase()} DE {anio}

          </span>

          <h2>
            Canal Recuperador vs. mes anterior
          </h2>

          <p>

            {mes} contra {previo},
            ambos hasta el día {dia}.

          </p>

        </div>


        <div
          className={
            "comparativa-rx-balance " +
            clase(d)
          }
        >

          <strong>
            {signo(d)}
          </strong>

          <span>

            {d > 0
              ? "RX arriba"
              : d < 0
                ? "RX abajo"
                : "Mismo resultado"}

          </span>

        </div>

      </div>


      {/* ==========================================
          INDICADORES PRINCIPALES
      ========================================== */}

      <div className="comparativa-rx-kpis">


        {/* MES ACTUAL */}

        <article>

          <span>
            {mes}
          </span>

          <strong>
            {numero(a)}
          </strong>

          <small>
            RX del canal
          </small>

        </article>


        {/* MES ANTERIOR */}

        <article>

          <span>
            {previo}
          </span>

          <strong>
            {numero(b)}
          </strong>

          <small>
            Al día {dia}
          </small>

        </article>


        {/* DIFERENCIA */}

        <article className={clase(d)}>

          <span>
            Diferencia
          </span>

          <strong>
            {signo(d)}
          </strong>

          <small>
            RX acumuladas
          </small>

        </article>


        {/* VARIACIÓN */}

        <article className={clase(d)}>

          <span>
            Variación
          </span>

          <strong>
            {porcentaje(a, b)}
          </strong>

          <small>
            Contra el mes anterior
          </small>

        </article>

      </div>


      {/* ==========================================
          COMPARATIVA POR INTEGRANTE
      ========================================== */}

      <div className="comparativa-rx-bloque">

        <div className="comparativa-rx-titulo-tabla">

          <div>

            <span>
              RESULTADO INDIVIDUAL
            </span>

            <h3>
              Comparativa por integrante
            </h3>

          </div>

          <p>
            Del mayor déficit a la mayor mejora.
          </p>

        </div>


        <div
          className="comparativa-rx-tabla-contenedor comparativa-rx-tabla-integrantes-contenedor"
        >

          <table
            className="comparativa-rx-tabla comparativa-rx-tabla-integrantes"
          >

            {encabezado("Integrante")}


            <tbody>


              {/* INTEGRANTES DE PLANTILLA */}

              {integrantes.map(
                r => (

                  <Fila
                    key={r.nombre}
                    {...r}
                  />

                )
              )}


              {/* RECUPERACIONES FUERA DE PLANTILLA */}

              {(
                fuera > 0 ||
                antes > 0
              ) && (

                <Fila
                  nombre="Fuera de la plantilla del equipo"
                  actual={fuera}
                  anterior={antes}
                />

              )}

            </tbody>


            {/* TOTAL GENERAL DEL CANAL */}

            <tfoot>

              <Fila
                total
                nombre="Total canal Recuperador"
                actual={a}
                anterior={b}
              />

            </tfoot>

          </table>

        </div>


        {/* ========================================
            NOTA DINÁMICA DE CONCILIACIÓN
        ======================================== */}

        <p className="comparativa-rx-conciliacion">

          <strong>
            Nota.
          </strong>{" "}

          El total incluye todas las RX del canal
          Recuperador, incluso las de quienes solo
          tuvieron actividad en uno de los dos periodos.

          {(
            fuera > 0 ||
            antes > 0
          ) && (

            <>

              {" "}Las RX fuera de la plantilla actual
              del equipo ya están incluidas en el total
              {" "}({numero(fuera)} en {mes}
              {" y "}
              {numero(antes)} en {previo}).

            </>

          )}

        </p>

      </div>


      {/* ==========================================
          COMPARATIVA POR CANAL
      ========================================== */}

      <div className="comparativa-rx-bloque">

        <div className="comparativa-rx-titulo-tabla">

          <div>

            <span>
              RECUPERACIONES POR CANAL
            </span>

            <h3>
              Comparativa vs. mes anterior
            </h3>

          </div>

          <p>
            Acumulado al día {dia}.
          </p>

        </div>


        <div className="comparativa-rx-tabla-contenedor">

          <table className="comparativa-rx-tabla">

            {encabezado("Canal")}

            <tbody>

              {canales.map(
                r => (

                  <Fila
                    key={r.canal}
                    nombre={r.canal}
                    actual={r.actual}
                    anterior={r.anterior}
                  />

                )
              )}

            </tbody>

          </table>

        </div>

      </div>


      {/* ==========================================
          COMPARATIVA DIARIA Y ACUMULADA
      ========================================== */}

      <div
        className="comparativa-rx-titulo-tabla comparativa-rx-titulo-diario"
      >

        <div>

          <span>
            CANAL RECUPERADOR
          </span>

          <h3>
            Comparativa diaria y acumulada
          </h3>

        </div>

      </div>


      <div className="comparativa-rx-tabla-contenedor">

        <table className="comparativa-rx-tabla">

          <thead>

            <tr>

              <th>
                Día
              </th>

              <th>
                {mes}
              </th>

              <th>
                {previo}
              </th>

              <th>
                Dif. día
              </th>

              <th>
                Acum. {mes}
              </th>

              <th>
                Acum. {previo}
              </th>

              <th>
                Dif. acumulada
              </th>

            </tr>

          </thead>


          <tbody>

            {(datos.detalle ?? []).map(
              r => (

                <tr
                  key={r.dia}
                  className={
                    r.dia === dia
                      ? "comparativa-rx-fila-corte"
                      : ""
                  }
                >

                  <td>
                    {r.dia}
                  </td>

                  <td>
                    {numero(r.actual)}
                  </td>

                  <td>
                    {numero(r.anterior)}
                  </td>

                  <td
                    className={
                      clase(r.diferenciaDia)
                    }
                  >

                    {signo(r.diferenciaDia)}

                  </td>

                  <td>
                    {numero(r.acumuladoActual)}
                  </td>

                  <td>
                    {numero(r.acumuladoAnterior)}
                  </td>

                  <td
                    className={
                      clase(
                        r.diferenciaAcumulada
                      )
                    }
                  >

                    {signo(
                      r.diferenciaAcumulada
                    )}

                  </td>

                </tr>

              )
            )}

          </tbody>

        </table>

      </div>

    </section>

  );

}
