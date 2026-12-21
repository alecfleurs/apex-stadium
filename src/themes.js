/* Track themes: where the "ground" is and what it is. Off-road ground of type water or street is a trap:
   the car is respawned at its last checkpoint (the clock keeps running). */
export const THEMES = {
  stadium: { label: 'Stadium', groundY: -0.3, ground: 'grass', trapBelow: null },
  rooftop: { label: 'Rooftops', groundY: -44, ground: 'street', trapBelow: -10 },
  harbor:  { label: 'Harbor', groundY: -2.4, ground: 'water', trapBelow: -1.6 }
};
export const themeOf = def => THEMES[def && def.theme] || THEMES.stadium;
