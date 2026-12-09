import * as THREE from "three";
import { MindARThree } from "mind-ar/dist/mindar-image-three.prod.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

// ==================================================
// 1. USTAWIENIA
// ==================================================

const BASE_URL = import.meta.env.BASE_URL || "/";

const SETTINGS = {
    targetFile: "assets/targets.mind",

    maxTrack: 1,
    pixelRatio: 1.0,

    ambientIntensity: 1.5,
    directionalIntensity: 2.0,

    // Ustawienia przezroczystości dla ZEWNĘTRZNYCH tekstur:
    // "blend"   - płynna przezroczystość PNG,
    // "cutout"  - wycinanie na podstawie alphaTest,
    // "opaque"  - bez przezroczystości,
    // "auto"    - nie zmieniaj ustawień materiału GLB.
    externalTextureAlphaMode: "auto",
    alphaTest: 0.5,

    debug: true,

    // WYGŁADZANIE TRACKINGU
    // Większa wartość = szybsze podążanie za targetem, mniejsze opóźnienie.
    positionSmoothing: 7.0,
    rotationSmoothing: 8.0,
    scaleSmoothing: 7.0,

    // Po utracie targetu utrzymaj ostatni obraz, a potem go wygaszaj.
    trackingLostHold: 0.25,
    trackingFadeSpeed: 5.0,
    trackingHideThreshold: 0.015
};

// ==================================================
// 2. KONFIGURACJA KART
// ==================================================

const cards = Array.from({ length: 12 }, (_, index) => {
    const id = index + 1;
    const folder = `assets/cards/card${String(id).padStart(2, "0")}`;

    return {
        id,
        name: `Karta ${id}`,
        folder,

        modelPath: `${folder}/model.glb`,
        maskPath: `${folder}/mask.glb`,

        model: {
            position: [0, 0, 0],
            rotation: [0, 0, 0],
            scale: [0.30, 0.30, 0.30]
        },

        mask: {
            position: [0, 0, 0],
            rotation: [0, 0, 0],
            scale: [0.30, 0.30, 0.30]
        },

        animation: {
            // null = wszystkie animacje
            // 0 = pierwsza animacja
            // [0, 2] = wybrane animacje
            clip: null,
            speed: 1
        },

        // ZEWNĘTRZNE TEKSTURY OBRAZKOWE
        //
        // GLB może już zawierać tekstury - wtedy GLTFLoader
        // wczytuje je automatycznie i ten obiekt może pozostać pusty.
        //
        // Możesz jednak nadpisać lub dodać mapy z plików PNG/JPG.
        //
        // Klucz "*" oznacza wszystkie materiały.
        // Możesz też wpisać dokładną nazwę materiału z Blendera.
        //
        // Ścieżki są względne wobec folderu danej karty.
        //
        // Przykład:
        // externalTextures: {
        //     "*": {
        //         map: "textures/albedo.png",
        //         normalMap: "textures/normal.png",
        //         roughnessMap: "textures/roughness.png",
        //         metalnessMap: "textures/metalness.png",
        //         alphaMap: "textures/alpha.png",
        //         alphaMode: "blend"
        //     }
        // }

        externalTextures: {}
    };
});

// ==================================================
// 3. INDYWIDUALNE USTAWIENIA
// ==================================================

/*
 c *ards[0].model.position = [0, 0, 0];
 cards[0].model.rotation = [0, 0, 0];
 cards[0].model.scale = [0.003, 0.003, 0.003];

 cards[0].mask.position = [0, 0, 0];
 cards[0].mask.rotation = [0, 0, 0];
 cards[0].mask.scale = [0.003, 0.003, 0.003];

 cards[0].animation.clip = null;
 cards[0].animation.speed = 1.0;

 // Przykład zewnętrznych tekstur dla wszystkich materiałów karty 1:
 cards[0].externalTextures = {
 "*": {
 map: "textures/kolor.png",
normalMap: "textures/normal.png",
roughnessMap: "textures/roughness.png",
alphaMode: "blend"
}
};

// Przykład tylko dla materiału o nazwie "Material.001":
cards[0].externalTextures = {
"Material.001": {
map: "textures/material001_color.png",
alphaMode: "cutout"
}
};
*/

// ==================================================
// 4. ELEMENTY HTML
// ==================================================

const container = document.querySelector("#ar-container");
const welcome = document.querySelector("#welcome");
const startButton = document.querySelector("#start-button");
const stopButton = document.querySelector("#stop-button");
const loading = document.querySelector("#loading");
const status = document.querySelector("#status");

if (!container || !welcome || !startButton || !stopButton || !loading || !status) {
    throw new Error("Nie znaleziono wymaganych elementów HTML.");
}

// ==================================================
// 5. ZMIENNE GLOBALNE
// ==================================================

let mindar = null;
let renderer = null;
let scene = null;
let camera = null;

let running = false;
let sessionId = 0;

const clock = new THREE.Clock();
const cardStates = [];

const gltfLoader = new GLTFLoader();
const textureLoader = new THREE.TextureLoader();

// ==================================================
// 6. MATERIAŁ MASKUJĄCY
// ==================================================

const MASK_MATERIAL = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    colorWrite: false,
    depthWrite: true,
    depthTest: true,
    side: THREE.DoubleSide,
    transparent: false,
    blending: THREE.NoBlending
});
// ==================================================
// Flat shading
// ==================================================
function setFlatShading(model) {
    model.traverse(child => {
        if (!child.isMesh || !child.material) return;

        const materials = Array.isArray(child.material)
        ? child.material
        : [child.material];

        materials.forEach(material => {
            material.flatShading = true;
            material.needsUpdate = true;
        });
    });
}
// ==================================================
// 7. POMOCNICZE
// ==================================================

function assetURL(path) {
    if (/^(https?:)?\/\//i.test(path) || path.startsWith("data:") || path.startsWith("blob:")) {
        return path;
    }

    const cleanPath = String(path).replace(/^\/+/, "");
    return `${BASE_URL}${cleanPath}`;
}

function textureURL(path, cardFolder) {
    if (/^(https?:)?\/\//i.test(path) || path.startsWith("data:") || path.startsWith("blob:")) {
        return path;
    }

    // Ścieżka rozpoczynająca się od "assets/" jest liczona od katalogu public.
    if (path.replace(/^\/+/, "").startsWith("assets/")) {
        return assetURL(path);
    }

    return assetURL(`${cardFolder}/${path}`);
}

function applyTransform(object, transform) {
    object.position.set(...transform.position);
    object.rotation.set(...transform.rotation);
    object.scale.set(...transform.scale);
}

function isAbortError(error) {
    return error?.name === "AbortError";
}

function createAbortError() {
    return new DOMException("Ładowanie anulowane", "AbortError");
}

// ==================================================
// 8. ZWALNIANIE ZASOBÓW
// ==================================================

function disposeMaterial(material) {
    if (!material || material === MASK_MATERIAL) return;

    const textures = new Set();

    Object.values(material).forEach(value => {
        if (value?.isTexture) textures.add(value);
    });

        textures.forEach(texture => texture.dispose());
        material.dispose();
}

function disposeTree(object) {
    if (!object) return;

    const geometries = new Set();
    const materials = new Set();
    const textures = new Set();

    object.traverse(child => {
        if (child.geometry) geometries.add(child.geometry);
        if (!child.material) return;

        const list = Array.isArray(child.material) ? child.material : [child.material];

        list.forEach(material => {
            if (!material || material === MASK_MATERIAL) return;

            materials.add(material);

            Object.values(material).forEach(value => {
                if (value?.isTexture) textures.add(value);
            });
        });
    });

    geometries.forEach(item => item.dispose());
    textures.forEach(item => item.dispose());
    materials.forEach(item => item.dispose());
}

// ==================================================
// 9. WCZYTYWANIE GLB
// ==================================================

async function loadGLB(path, signal) {
    const url = assetURL(path);

    const response = await fetch(url, { signal });

    if (!response.ok) {
        throw new Error(`Błąd HTTP ${response.status}: ${url}`);
    }

    const buffer = await response.arrayBuffer();

    if (signal.aborted) throw createAbortError();

    // Katalog bazowy jest potrzebny GLTFLoaderowi, gdyby plik
    // glTF odwoływał się do zewnętrznych zasobów.
    const resourcePath = new URL(".", new URL(url, document.baseURI)).href;

    const gltf = await gltfLoader.parseAsync(buffer, resourcePath);

    if (signal.aborted) {
        disposeTree(gltf.scene);
        throw createAbortError();
    }

    return gltf;
}
// ==================================================
// 10. PRZYGOTOWANIE TEKSTUR GLB
// ==================================================

function prepareGLTFTexture(texture, isColorTexture = false) {
    if (!texture?.isTexture) return;

    // GLTFLoader zwykle ustawia te właściwości sam.
    // Ustawiamy je jawnie dla pewności.
    texture.colorSpace = isColorTexture ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.needsUpdate = true;
}

function prepareGLTFMaterial(material) {
    if (!material) return;

    prepareGLTFTexture(material.map, true);
    prepareGLTFTexture(material.emissiveMap, true);

    prepareGLTFTexture(material.normalMap);
    prepareGLTFTexture(material.roughnessMap);
    prepareGLTFTexture(material.metalnessMap);
    prepareGLTFTexture(material.alphaMap);
    prepareGLTFTexture(material.aoMap);
    prepareGLTFTexture(material.lightMap);
    prepareGLTFTexture(material.bumpMap);
    prepareGLTFTexture(material.displacementMap);

    material.needsUpdate = true;
}

// ==================================================
// 11. WCZYTYWANIE ZEWNĘTRZNYCH TEKSTUR PNG/JPG
// ==================================================

async function loadExternalTexture(path, cardFolder, isColorTexture) {
    const url = textureURL(path, cardFolder);
    const texture = await textureLoader.loadAsync(url);

    // Dla tekstur przypisywanych do materiałów glTF ustawiamy
    // orientację zgodną z konwencją glTF.
    texture.flipY = false;

    texture.colorSpace = isColorTexture ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.needsUpdate = true;

    return texture;
}

function setExternalAlphaMode(material, mode) {
    if (!mode || mode === "auto") return;

    if (mode === "blend") {
        material.transparent = true;
        material.depthWrite = false;
        material.alphaTest = 0;
    } else if (mode === "cutout") {
        material.transparent = false;
        material.depthWrite = true;
        material.alphaTest = SETTINGS.alphaTest;
    } else if (mode === "opaque") {
        material.transparent = false;
        material.depthWrite = true;
        material.alphaTest = 0;
    }

    material.needsUpdate = true;
}

async function applyExternalTextures(model, config) {
    const textureRules = config.externalTextures || {};
    const ruleNames = Object.keys(textureRules);

    if (ruleNames.length === 0) return;

    // Cache zapobiega wielokrotnemu pobieraniu tego samego obrazu
    // w obrębie jednego modelu.
    const textureCache = new Map();

    async function getTexture(path, isColorTexture) {
        if (!path) return null;

        const cacheKey = `${path}|${isColorTexture ? "color" : "data"}`;

        if (!textureCache.has(cacheKey)) {
            textureCache.set(
                cacheKey,
                loadExternalTexture(path, config.folder, isColorTexture)
            );
        }

        return textureCache.get(cacheKey);
    }

    const jobs = [];

    model.traverse(child => {
        if (!child.isMesh || !child.material) return;

        const materials = Array.isArray(child.material) ? child.material : [child.material];

        materials.forEach(material => {
            if (!material) return;

            const rule = textureRules[material.name] || textureRules["*"];
            if (!rule) return;

            jobs.push((async () => {
                const assignments = [
                    ["map", true],
                    ["emissiveMap", true],
                    ["normalMap", false],
                    ["roughnessMap", false],
                    ["metalnessMap", false],
                    ["aoMap", false],
                    ["alphaMap", false],
                    ["bumpMap", false],
                    ["displacementMap", false]
                ];

                for (const [property, isColor] of assignments) {
                    if (!rule[property]) continue;

                    const texture = await getTexture(rule[property], isColor);
                    if (texture) material[property] = texture;
                }

                if (rule.color) {
                    material.color.set(rule.color);
                }

                if (typeof rule.opacity === "number") {
                    material.opacity = THREE.MathUtils.clamp(rule.opacity, 0, 1);
                }

                if (typeof rule.alphaTest === "number") {
                    material.alphaTest = rule.alphaTest;
                }

                if (rule.alphaMode) {
                    setExternalAlphaMode(material, rule.alphaMode);
                } else if (rule.alphaMap) {
                    material.transparent = true;
                    material.depthWrite = false;
                }

                material.needsUpdate = true;

                if (SETTINGS.debug) {
                    console.log(
                        `Tekstury przypisane: ${config.name} / ${material.name || "bez nazwy"}`
                    );
                }
            })());
        });
    });

    await Promise.all(jobs);
}

// ==================================================
// 12. PRZYGOTOWANIE MODELU
// ==================================================

async function prepareModel(gltf, config) {
    const model = gltf.scene;

    applyTransform(model, config.model);

    model.traverse(child => {
        if (!child.isMesh) return;

        child.castShadow = false;
        child.receiveShadow = false;

        const materials = Array.isArray(child.material) ? child.material : [child.material];
        materials.forEach(prepareGLTFMaterial);
    });

    // Tekstury zewnętrzne mogą nadpisać mapy zapisane w GLB.
    await applyExternalTextures(model, config);

    model.updateMatrixWorld(true);

    return model;
}

// ==================================================
// 13. PRZYGOTOWANIE MASKI
// ==================================================

function prepareMask(gltf, config) {
    const mask = gltf.scene;

    applyTransform(mask, config.mask);

    mask.traverse(child => {
        if (!child.isMesh) return;

        const originalMaterials = Array.isArray(child.material)
        ? child.material
        : [child.material];

        originalMaterials.forEach(disposeMaterial);

        child.material = MASK_MATERIAL;
        child.renderOrder = 0;
        child.castShadow = false;
        child.receiveShadow = false;
    });

    mask.updateMatrixWorld(true);

    return mask;
}

// ==================================================
// 14. DIAGNOSTYKA ANIMACJI
// ==================================================

function logAnimations(gltf, config) {
    const clips = gltf.animations || [];

    if (!SETTINGS.debug) return;

    console.group(`Animacje: ${config.name}`);
    console.log("Liczba klipów:", clips.length);

    clips.forEach((clip, index) => {
        console.log({
            index,
            name: clip.name,
            duration: clip.duration,
            tracks: clip.tracks.length,
            trackNames: clip.tracks.map(track => track.name)
        });
    });

    console.groupEnd();
}

// ==================================================
// 15. ANIMACJE GLB
// ==================================================

function setupAnimation(model, clips, config) {
    if (!clips || clips.length === 0) {
        if (SETTINGS.debug) console.warn(`${config.name}: brak animacji.`);
        return null;
    }

    let selectedClips;

    if (config.animation.clip === null) {
        selectedClips = clips;
    } else if (Array.isArray(config.animation.clip)) {
        selectedClips = config.animation.clip.map(index => clips[index]).filter(Boolean);
    } else {
        const clip = clips[config.animation.clip];
        selectedClips = clip ? [clip] : [];
    }

    if (selectedClips.length === 0) {
        console.warn(`${config.name}: nie znaleziono wybranych animacji.`);
        return null;
    }

    const mixer = new THREE.AnimationMixer(model);

    selectedClips.forEach(clip => {
        const action = mixer.clipAction(clip);
        action.reset();
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.timeScale = config.animation.speed;
        action.play();
    });

    if (SETTINGS.debug) {
        console.log(
            `${config.name}: uruchomiono ${selectedClips.length}/${clips.length} animacji.`
        );
    }

    return mixer;
}

// ==================================================
// 16. STAN KARTY
// ==================================================

function createCardState(config) {
    return {
        config,

        found: false,
        loaded: false,
        loading: false,
        cancelled: false,
        error: null,

        loadPromise: null,
        controller: null,

        // poseRoot jest niezależny od surowego anchoru MindAR.
        // Jego transformację aktualizuje nasz filtr wygładzający.
        poseRoot: new THREE.Group(),
        root: new THREE.Group(),
        anchor: null,

        poseInitialized: false,
        smoothPosition: new THREE.Vector3(),
        smoothQuaternion: new THREE.Quaternion(),
        smoothScale: new THREE.Vector3(1, 1, 1),

        // Stan wygaszania po utracie targetu.
        lostAt: null,
        fade: 1,
        fadeMaterials: [],

        model: null,
        mask: null,
        mixer: null
    };
}

// ==================================================
// 17. ŁADOWANIE MODELU I MASKI KARTY
// ==================================================

async function loadCard(state, currentSession) {
    const config = state.config;

    let modelGltf = null;
    let maskGltf = null;
    let model = null;
    let mask = null;

    const controller = new AbortController();
    state.controller = controller;

    function isValid() {
        return (
            running &&
            sessionId === currentSession &&
            !state.cancelled &&
            !controller.signal.aborted
        );
    }

    try {
        console.log(`Ładowanie: ${config.name}`);

        const results = await Promise.allSettled([
            loadGLB(config.modelPath, controller.signal),
                                                 loadGLB(config.maskPath, controller.signal)
        ]);

        if (results[0].status === "fulfilled") modelGltf = results[0].value;
        if (results[1].status === "fulfilled") maskGltf = results[1].value;

        const failed = results.find(result => result.status === "rejected");
        if (failed) throw failed.reason;

        if (!isValid()) {
            if (modelGltf) disposeTree(modelGltf.scene);
            if (maskGltf) disposeTree(maskGltf.scene);
            return;
        }

        model = await prepareModel(modelGltf, config);
        mask = prepareMask(maskGltf, config);

        if (!isValid()) {
            disposeTree(model);
            disposeTree(mask);
            return;
        }

        logAnimations(modelGltf, config);

        state.root.add(mask);
        state.root.add(model);

        state.model = model;
        state.mask = mask;
        state.fadeMaterials = collectFadeMaterials(model);
        state.mixer = setupAnimation(model, modelGltf.animations, config);

        if (!isValid()) {
            if (state.mixer) {
                state.mixer.stopAllAction();
                state.mixer.uncacheRoot(model);
            }

            state.root.remove(mask);
            state.root.remove(model);

            disposeTree(model);
            disposeTree(mask);

            state.model = null;
            state.mask = null;
            state.mixer = null;
            return;
        }

        state.loaded = true;
        state.loading = false;
        state.root.visible = state.found;
        state.fade = state.found ? 1 : 0;
        state.lostAt = state.found ? null : state.lostAt;
        applyModelFade(state, state.fade);
        state.error = null;

        console.log(`Załadowano: ${config.name}`);
    } catch (error) {
        if (model && model.parent !== state.root) disposeTree(model);
        if (mask && mask.parent !== state.root) disposeTree(mask);

        if (modelGltf && !model) disposeTree(modelGltf.scene);
        if (maskGltf && !mask) disposeTree(maskGltf.scene);

        if (state.mixer) {
            state.mixer.stopAllAction();
            if (state.model) state.mixer.uncacheRoot(state.model);
        }

        state.root.clear();

        state.model = null;
        state.mask = null;
        state.mixer = null;
        state.fadeMaterials = [];

        state.loaded = false;
        state.loading = false;

        if (isAbortError(error) || !isValid()) return;

        state.error = error;

        console.error(`Błąd ładowania: ${config.name}`, error);
        throw error;
    } finally {
        state.loading = false;

        if (state.controller === controller) {
            state.controller = null;
        }
    }
}
// ==================================================
// 18. LAZY LOADING + CACHE
// ==================================================

function ensureCardLoaded(state) {
    if (state.loaded) {
        state.root.visible = state.found;
        return Promise.resolve();
    }

    if (state.loadPromise) return state.loadPromise;
    if (state.error) return Promise.reject(state.error);

    const currentSession = sessionId;

    state.loading = true;
    state.cancelled = false;

    const promise = loadCard(state, currentSession);
    state.loadPromise = promise;

    promise.finally(() => {
        if (state.loadPromise === promise) state.loadPromise = null;
    }).catch(() => {});

        return promise;
}

// ==================================================
// 19. ANULOWANIE ŁADOWANIA
// ==================================================

function cancelCardLoading(state) {
    state.cancelled = true;

    if (state.controller) {
        state.controller.abort();
    }
}

// ==================================================
// 20. STATUS
// ==================================================

function updateStatus() {
    const visibleCards = cardStates.filter(state => state.found);

    if (visibleCards.length === 0) {
        status.textContent = "Oczekiwanie na kartę...";
        return;
    }

    const names = visibleCards.map(state => state.config.name);
    status.textContent = `Wykryto ${visibleCards.length} kart: ${names.join(", ")}`;
}

// ==================================================
// 21. WYKRYCIE KARTY
// ==================================================

function onCardFound(state) {
    if (!running || state.cancelled) return;

    state.found = true;
    updateStatus();

    state.lostAt = null;
    state.root.visible = true;

    if (state.loaded) {
        return;
    }

    ensureCardLoaded(state).catch(error => {
        if (state.cancelled || !running) return;

        status.textContent =
        `Nie udało się załadować ${state.config.name}: ${error.message}`;
    });
}

// ==================================================
// 22. UTRATA KARTY
// ==================================================

function onCardLost(state) {
    state.found = false;

    // Nie ukrywamy modelu od razu. Zatrzymujemy ostatnią transformację,
    // czekamy przez trackingLostHold, a następnie wygaszamy model.
    state.lostAt = performance.now() / 1000;

    updateStatus();
}

// ==================================================
// 23. INICJALIZACJA AR
// ==================================================

function initializeAR() {
    mindar = new MindARThree({
        container,
        imageTargetSrc: assetURL(SETTINGS.targetFile),
                             maxTrack: SETTINGS.maxTrack,
                             uiLoading: "no",
                             uiScanning: "no",
                             uiError: "no"
    });

    renderer = mindar.renderer;
    scene = mindar.scene;
    camera = mindar.camera;

    renderer.setPixelRatio(
        Math.min(window.devicePixelRatio || 1, SETTINGS.pixelRatio)
    );

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = false;

    scene.add(
        new THREE.AmbientLight(0xffffff, SETTINGS.ambientIntensity)
    );

    const light = new THREE.DirectionalLight(
        0xdddddd,
        SETTINGS.directionalIntensity
    );

    //light.position.set(4, 2, 3);
    scene.add(light);

    cards.forEach((config, index) => {
        const anchor = mindar.addAnchor(index);
        const state = createCardState(config);

        state.anchor = anchor.group;
        state.poseRoot.add(state.root);
        scene.add(state.poseRoot);

        cardStates.push(state);

        anchor.onTargetFound = () => onCardFound(state);
        anchor.onTargetLost = () => onCardLost(state);
    });
}

// ==================================================
// 24. WYGŁADZANIE TRANSFORMACJI I WYGASZANIE
// ==================================================

const rawPosition = new THREE.Vector3();
const rawQuaternion = new THREE.Quaternion();
const rawScale = new THREE.Vector3();

function collectFadeMaterials(model) {
    const result = [];
    const seen = new Set();

    model.traverse(child => {
        if (!child.isMesh || !child.material) return;

        const materials = Array.isArray(child.material)
        ? child.material
        : [child.material];

        materials.forEach(material => {
            if (!material || seen.has(material)) return;
            seen.add(material);

            result.push({
                material,
                opacity: material.opacity,
                transparent: material.transparent,
                depthWrite: material.depthWrite
            });
        });
    });

    return result;
}

function applyModelFade(state, amount) {
    const fade = THREE.MathUtils.clamp(amount, 0, 1);

    for (const item of state.fadeMaterials) {
        const material = item.material;

        if (fade >= 0.999) {
            material.opacity = item.opacity;
            material.transparent = item.transparent;
            material.depthWrite = item.depthWrite;
        } else {
            material.transparent = true;
            material.opacity = item.opacity * fade;

            // W trakcie zanikania wyłączamy zapis głębokości,
            // aby półprzezroczyste powierzchnie nie zasłaniały się błędnie.
            material.depthWrite = false;
        }

        material.needsUpdate = true;
    }
}

function updateSmoothedPose(state, delta) {
    if (!state.found || !state.anchor) return;

    // MindAR aktualizuje macierz anchor.group. Odczytujemy ją,
    // ale nie zmieniamy jej — filtr działa na osobnej grupie poseRoot.
    state.anchor.updateWorldMatrix(true, false);
    state.anchor.matrixWorld.decompose(rawPosition, rawQuaternion, rawScale);

    if (!state.poseInitialized) {
        state.smoothPosition.copy(rawPosition);
        state.smoothQuaternion.copy(rawQuaternion);
        state.smoothScale.copy(rawScale);
        state.poseInitialized = true;
    } else {
        const positionAlpha = 1 - Math.exp(-SETTINGS.positionSmoothing * delta);
        const rotationAlpha = 1 - Math.exp(-SETTINGS.rotationSmoothing * delta);
        const scaleAlpha = 1 - Math.exp(-SETTINGS.scaleSmoothing * delta);

        state.smoothPosition.lerp(rawPosition, positionAlpha);
        state.smoothQuaternion.slerp(rawQuaternion, rotationAlpha);
        state.smoothScale.lerp(rawScale, scaleAlpha);
    }

    state.poseRoot.position.copy(state.smoothPosition);
    state.poseRoot.quaternion.copy(state.smoothQuaternion);
    state.poseRoot.scale.copy(state.smoothScale);
}

function updateCardFade(state, delta, now) {
    if (!state.loaded) return;

    let targetFade = 1;

    if (!state.found && state.lostAt !== null) {
        const lostDuration = now - state.lostAt;

        if (lostDuration >= SETTINGS.trackingLostHold) {
            targetFade = 0;
        }
    }

    const fadeAlpha = 1 - Math.exp(-SETTINGS.trackingFadeSpeed * delta);
    state.fade += (targetFade - state.fade) * fadeAlpha;

    if (state.found) {
        state.root.visible = true;
    }

    applyModelFade(state, state.fade);

    if (!state.found && state.fade <= SETTINGS.trackingHideThreshold) {
        state.fade = 0;
        applyModelFade(state, 0);
        state.root.visible = false;
    }
}

function renderLoop() {
    if (!running || !renderer) return;

    const delta = Math.min(clock.getDelta(), 0.05);
    const now = performance.now() / 1000;

    for (const state of cardStates) {
        updateSmoothedPose(state, delta);
        updateCardFade(state, delta, now);

        // Animacje GLB działają również podczas krótkiego wygaszania.
        if (state.loaded && state.mixer && state.root.visible) {
            state.mixer.update(delta);
        }
    }

    renderer.render(scene, camera);
}
// ==================================================
// 25. CZYSZCZENIE SESJI
// ==================================================

function cleanupStates() {
    cardStates.forEach(state => {
        cancelCardLoading(state);

        if (state.mixer) {
            state.mixer.stopAllAction();

            if (state.model) {
                state.mixer.uncacheRoot(state.model);
            }
        }

        disposeTree(state.root);
        state.root.clear();
        state.poseRoot.remove(state.root);

        if (state.poseRoot.parent) {
            state.poseRoot.parent.remove(state.poseRoot);
        }

        state.model = null;
        state.mask = null;
        state.mixer = null;
        state.fadeMaterials = [];
        state.anchor = null;
        state.poseInitialized = false;
        state.lostAt = null;

        state.loaded = false;
        state.loading = false;
        state.loadPromise = null;
    });

    cardStates.length = 0;
}

// ==================================================
// 26. START AR
// ==================================================

async function startAR() {
    if (running || mindar) return;

    startButton.disabled = true;

    welcome.classList.add("hidden");
    loading.classList.remove("hidden");
    status.textContent = "Przygotowywanie aplikacji...";

    const currentSession = ++sessionId;

    try {
        cardStates.length = 0;

        initializeAR();

        const currentMindar = mindar;
        await currentMindar.start();

        if (sessionId !== currentSession || mindar !== currentMindar) {
            return;
        }

        running = true;
        clock.start();

        renderer.setAnimationLoop(renderLoop);

        loading.classList.add("hidden");
        stopButton.classList.remove("hidden");
        status.textContent = "Oczekiwanie na karty...";
    } catch (error) {
        if (sessionId !== currentSession) return;

        console.error("Błąd uruchamiania AR:", error);

        cleanupStates();

        if (mindar) {
            try {
                mindar.stop();
            } catch (stopError) {
                console.error(stopError);
            }
        }

        mindar = null;
        renderer = null;
        scene = null;
        camera = null;

        running = false;

        loading.classList.add("hidden");
        welcome.classList.remove("hidden");
        status.textContent = "Nie udało się uruchomić kamery.";
    } finally {
        startButton.disabled = false;
    }
}

// ==================================================
// 27. STOP AR
// ==================================================

function stopAR() {
    if (!mindar) return;

    running = false;
    sessionId++;

    if (renderer) {
        renderer.setAnimationLoop(null);
    }

    cleanupStates();

    const oldMindar = mindar;
    mindar = null;

    try {
        oldMindar.stop();
    } catch (error) {
        console.error("Błąd zatrzymywania MindAR:", error);
    }

    renderer = null;
    scene = null;
    camera = null;

    stopButton.classList.add("hidden");
    loading.classList.add("hidden");
    welcome.classList.remove("hidden");

    status.textContent = "AR zatrzymane.";
}

// ==================================================
// 28. PRZYCISKI
// ==================================================

startButton.addEventListener("click", startAR);
stopButton.addEventListener("click", stopAR);

// ==================================================
// 29. ZMIANA ROZMIARU OKNA
// ==================================================

window.addEventListener("resize", () => {
    if (!renderer) return;

    renderer.setSize(window.innerWidth, window.innerHeight);
});
