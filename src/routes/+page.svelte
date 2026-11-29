<script lang="ts">
  import { asset } from "$app/paths";
  import BrandLogo from "../lib/brand/BrandLogo.svelte";
</script>

<svelte:head><title>Registro SMMUN 2027 · Our Spark</title></svelte:head>

<main class="cover">
  <img
    class="sky"
    width="1024"
    height="683"
    src={asset("brand/backgrounds/dark-starfield.webp")}
    alt=""
  />
  <img
    class="horizon"
    width="750"
    height="1334"
    src={asset("brand/elements/planet-horizon.png")}
    alt=""
  />
  <div class="identity">
    <BrandLogo decorative />
    <h1>Registro SMMUN 2027</h1>
    <img
      class="signature"
      width="602"
      height="293"
      src={asset("brand/elements/our-spark-wordmark.png")}
      alt="Our Spark"
    />
    <p>Las inscripciones aún no están abiertas.</p>
  </div>
</main>

<style>
  .cover {
    position: relative;
    isolation: isolate;
    overflow: hidden;
    display: grid;
    place-items: center;
    min-height: 100svh;
    padding: var(--space-8) var(--space-5) clamp(8rem, 21vh, 15rem);
    text-align: center;
    background: var(--color-background);
  }
  .sky,
  .horizon {
    position: absolute;
    pointer-events: none;
    z-index: -1;
  }
  .sky {
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0.48;
  }
  .horizon {
    width: max(100%, 44rem);
    height: auto;
    bottom: min(-10rem, -28vw);
    left: 50%;
    transform: translateX(-50%);
  }
  .identity {
    --logo-width: clamp(8rem, 17vw, 14rem);
    display: grid;
    justify-items: center;
  }
  h1 {
    margin: var(--space-5) 0 0;
    font-size: clamp(1.8rem, 4vw, 3.5rem);
    letter-spacing: -0.035em;
  }
  .signature {
    width: clamp(7rem, 12vw, 10rem);
    height: auto;
  }
  p {
    margin: var(--space-4) 0 0;
    padding: var(--space-2) var(--space-4);
    border-radius: var(--radius-md);
    background: var(--color-background);
  }
</style>
