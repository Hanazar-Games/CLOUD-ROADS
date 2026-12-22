export const skyShader = /* glsl */`
  uniform vec3 sunDirection, sunColor, zenithColor, horizonColor, hazeColor, ambientColor;
  uniform vec2 solar;
  uniform float immersion, weatherCover, nightAmount, planet;

  vec3 skyGradient(vec3 ray) {
    float height = max(ray.y, 0.0);
    float facing = pow(max(0.0, dot(ray, sunDirection)), 4.0);
    vec3 horizon = mix(hazeColor, horizonColor, 0.25 + facing * 0.75);
    vec3 clearSky = mix(horizon, zenithColor, 1.0 - exp(-height * 6.5));
    if (planet == 0.0) {
      float dusk = 1.0 - smoothstep(0.0, 0.48, abs(sunDirection.y));
      float glow = dusk * (1.0 - nightAmount) * facing * facing * exp(-height * 3.0);
      clearSky += sunColor * glow * 0.26;
    }
    vec3 overcast = mix(hazeColor * 0.78, ambientColor * 0.53, smoothstep(0.0, 0.75, height));
    return mix(clearSky, overcast * (0.94 + 0.12 * facing), weatherCover);
  }

  vec3 skyColor(vec3 ray, vec3 sky, vec3 haze) {
    float alignment = clamp(dot(ray, sunDirection), -1.0, 1.0);
    float radius = 0.008;
    float disc = smoothstep(cos(radius * 1.2), cos(radius * 0.85), alignment);
    float halo = 0.34 / (1.0 + 720.0 * (1.0 - alignment)) + pow(max(alignment, 0.0), 24.0) * 0.1;
    float aboveHorizon = smoothstep(-0.005, 0.005, ray.y);
    sky += sunColor * (disc * 8.0 * aboveHorizon + halo * (planet == 1.0 ? 0.0 : 1.0)) * (1.0 - weatherCover) * (1.0 - nightAmount);
    if (nightAmount > 0.0 || planet == 1.0) {
      vec3 starCell = floor(ray * 650.0);
      float star = fract(sin(dot(starCell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
      float stars = smoothstep(0.9985, 1.0, star) * smoothstep(0.0, 0.25, ray.y);
      sky += vec3(0.42, 0.5, 0.65) * stars * (planet == 1.0 ? 0.45 + nightAmount * 0.55 : nightAmount) * (1.0 - weatherCover);
      if (planet == 0.0) {
        float moonAlignment = min(1.0, dot(ray, normalize(vec3(0.45, 0.55, -0.7))));
        float moon = smoothstep(0.99982, 0.9999, moonAlignment) + 0.12 / (1.0 + 380.0 * (1.0 - moonAlignment));
        sky += vec3(0.7, 0.8, 1.0) * moon * nightAmount * (1.0 - weatherCover);
      }
    }
    if (planet == 1.0) {
      vec3 earthDirection = normalize(vec3(0.45, 0.55, -0.7));
      float earth = smoothstep(0.999, 0.99908, dot(ray, earthDirection));
      float land = smoothstep(0.1, 0.4, sin(ray.x * 280.0) * cos(ray.y * 350.0));
      sky = mix(sky, mix(vec3(0.08, 0.22, 0.52), vec3(0.36, 0.48, 0.38), land), earth);
    }
    return mix(sky, haze, immersion);
  }
`;
