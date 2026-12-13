<script lang="ts">
  import { seats, committees, seatState } from "./model";
  let pair = $state(false),
    official = $state(false);
  let prefs = $state<string[]>([]),
    choices = $state<string[][]>([]);
  const available = $derived(
    seats.filter((s) => seatState(s.id) !== "Ocupada" && (!pair || s.pair)),
  );
  const options = $derived(
    committees.filter((c) => available.some((s) => s.committee === c)),
  );

  function changeMode(select: HTMLSelectElement) {
    const nextPair = select.value === "Codelegación";
    if (nextPair) {
      const allowed = seats.filter((s) => s.pair && seatState(s.id) !== "Ocupada");
      const nextPrefs = prefs.map((name) =>
        allowed.some((s) => s.committee === name) ? name : "",
      );
      const nextChoices = choices.map((ids) =>
        ids.map((id) => allowed.some((s) => s.id === id) ? id : ""),
      );
      const incompatible = prefs.some((name, i) => name && !nextPrefs[i]) ||
        choices.some((ids, i) => ids.some((id, j) => id && !nextChoices[i][j]));
      if (incompatible && !window.confirm("Al cambiar a codelegación se quitarán las preferencias incompatibles. ¿Continuar?")) {
        select.value = "Individual";
        return;
      }
      prefs = nextPrefs;
      choices = nextChoices;
    }
    pair = nextPair;
  }
</script>

<p>
  Alta interna con datos ficticios. La recepción pública puede estar cerrada.
</p>
<label
  >Modalidad<select
    name="modalidad"
    onchange={(e) => changeMode(e.currentTarget)}><option>Individual</option><option>Codelegación</option></select
  ></label
>
<label
  >Pertenencia<select
    onchange={(e) => (official = e.currentTarget.value === "Oficial")}
    ><option>Independiente</option><option>Oficial</option></select
  ></label
>
{#each [0, 1] as i}<fieldset hidden={i === 1 && !pair} disabled={i === 1 && !pair}>
    <legend
      >{i === 0
        ? "Responsable de la inscripción"
        : "Segundo integrante"}</legend
    >
    <label>Nombre completo<input name={"persona" + i} required /></label><label
      >Institución educativa<input required /></label
    >
    <label
      >Fecha de nacimiento<input required type="date" max="2015-02-28" /></label
    ><small>Para este ejemplo, el modelo inicia el 1 de marzo de 2027.</small>
    <label
      >Nivel educativo<select required
        ><option value="">Seleccionar</option
        >{#each ["Secundaria", "Bachillerato", "Técnico superior", "Licenciatura", "Posgrado"] as l}<option
            >{l}</option
          >{/each}</select
      ></label
    >
    <label>Correo ficticio<input type="email" required /></label><label
      >Teléfono ficticio<input type="tel" required /></label
    >
    <div hidden={!official}><label
        >Código de muestra de DO-0001<select name={"codigo" + i} disabled={!official} required
          ><option value="">Seleccionar</option
          >{#each ["DEMO-06", "DEMO-07", "DEMO-08"] as code}<option
              >{code}</option
            >{/each}</select
        ></label
      ></div>
  </fieldset>{/each}
<div hidden={official}><label
    >Comprobante de muestra<select disabled={official} required
      ><option value="">Seleccionar</option><option
        >Comprobante ficticio.pdf</option
      ></select
    ></label
  ></div>
<fieldset>
  <legend>Preferencias ordenadas</legend>
  {#each options.slice(0, 3) as _, i}<label
      >Comité {i + 1}<select
        required
        bind:value={prefs[i]}
        onchange={() => (choices[i] = [])}
        ><option value="">Seleccionar</option>{#each options as c}<option
            disabled={prefs.some((v, j) => v === c && j !== i)}>{c}</option
          >{/each}</select
      ></label
    >
    {#if prefs[i]}{@const list = available.filter(
        (s) => s.committee === prefs[i],
      )}{#each list.slice(0, 3) as _, j}<label
          >Representación {j + 1}<select
            required
            value={choices[i]?.[j] || ""}
            onchange={(e) => {
              choices[i] ??= [];
              choices[i][j] = e.currentTarget.value;
            }}
            ><option value="">Seleccionar</option>{#each list as s}<option
                disabled={choices[i]?.some((v, k) => v === s.id && k !== j)}
                value={s.id}>{s.name}</option
              >{/each}</select
          ></label
        >{/each}{/if}{/each}
</fieldset>
