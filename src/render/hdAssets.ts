export interface HdArtPack {
  titleArt: HTMLImageElement;
  bgTropical: HTMLImageElement;
  bgForest: HTMLImageElement;
  bgUnderwater: HTMLImageElement;
  bgCave: HTMLImageElement;
  texGrass: HTMLImageElement;

  dizzy: {
    idle: HTMLImageElement;
    walk1: HTMLImageElement;
    walk2: HTMLImageElement;
    jump: HTMLImageElement;
    roll: HTMLImageElement;
    swim: HTMLImageElement;
    hurt: HTMLImageElement;
    cheer: HTMLImageElement;
  };

  props: {
    palm: HTMLImageElement;
    oak: HTMLImageElement;
    hut: HTMLImageElement;
    chest: HTMLImageElement;
    sign: HTMLImageElement;
    grave: HTMLImageElement;
  };

  critters: {
    shopkeeper: HTMLImageElement;
    angler: HTMLImageElement;
    crab: HTMLImageElement;
    jelly: HTMLImageElement;
    turtle: HTMLImageElement;
    wasp: HTMLImageElement;
    boat: HTMLImageElement;
    boulder: HTMLImageElement;
  };
}

function loadImg(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(new Error(`Failed to load ${url}: ${String(e)}`));
    img.src = url;
  });
}

export async function loadHdArtPack(): Promise<HdArtPack> {
  const b = './assets/hd';
  const [
    titleArt,
    bgTropical,
    bgForest,
    bgUnderwater,
    bgCave,
    texGrass,
    dIdle,
    dWalk1,
    dWalk2,
    dJump,
    dRoll,
    dSwim,
    dHurt,
    dCheer,
    pPalm,
    pOak,
    pHut,
    pChest,
    pSign,
    pGrave,
    cShop,
    cAngler,
    cCrab,
    cJelly,
    cTurtle,
    cWasp,
    cBoat,
    cBoulder,
  ] = await Promise.all([
    loadImg(`${b}/title_art.jpg`),
    loadImg(`${b}/bg_tropical.jpg`),
    loadImg(`${b}/bg_forest.jpg`),
    loadImg(`${b}/bg_underwater.jpg`),
    loadImg(`${b}/bg_cave.jpg`),
    loadImg(`${b}/tex_grass.jpg`),
    loadImg(`${b}/dizzy_idle.png`),
    loadImg(`${b}/dizzy_walk1.png`),
    loadImg(`${b}/dizzy_walk2.png`),
    loadImg(`${b}/dizzy_jump.png`),
    loadImg(`${b}/dizzy_roll.png`),
    loadImg(`${b}/dizzy_swim.png`),
    loadImg(`${b}/dizzy_hurt.png`),
    loadImg(`${b}/dizzy_cheer.png`),
    loadImg(`${b}/prop_palm.png`),
    loadImg(`${b}/prop_oak.png`),
    loadImg(`${b}/prop_hut.png`),
    loadImg(`${b}/prop_chest.png`),
    loadImg(`${b}/prop_sign.png`),
    loadImg(`${b}/prop_grave.png`),
    loadImg(`${b}/critter_shopkeeper.png`),
    loadImg(`${b}/critter_angler.png`),
    loadImg(`${b}/critter_crab.png`),
    loadImg(`${b}/critter_jelly.png`),
    loadImg(`${b}/critter_turtle.png`),
    loadImg(`${b}/critter_wasp.png`),
    loadImg(`${b}/critter_boat.png`),
    loadImg(`${b}/critter_boulder.png`),
  ]);

  return {
    titleArt,
    bgTropical,
    bgForest,
    bgUnderwater,
    bgCave,
    texGrass,
    dizzy: {
      idle: dIdle,
      walk1: dWalk1,
      walk2: dWalk2,
      jump: dJump,
      roll: dRoll,
      swim: dSwim,
      hurt: dHurt,
      cheer: dCheer,
    },
    props: {
      palm: pPalm,
      oak: pOak,
      hut: pHut,
      chest: pChest,
      sign: pSign,
      grave: pGrave,
    },
    critters: {
      shopkeeper: cShop,
      angler: cAngler,
      crab: cCrab,
      jelly: cJelly,
      turtle: cTurtle,
      wasp: cWasp,
      boat: cBoat,
      boulder: cBoulder,
    },
  };
}
