// The sound of the game: effects, the voices of the characters, loops (surroundings and engines) and the
// music. Effects and loops are decoded once and played through Web Audio, so a loop runs without a gap. The
// music streams from audio elements, a whole song decoded would take a lot of memory on a phone.

// loops are WAV files (no gap at the end), everything else MP3
const LOOPS = [
    "amb_wind",
    "amb_sea",
    "amb_birds",
    "amb_night",
    "amb_rain",
    "amb_city",
    "engine_diesel",
    "engine_electric",
    "engine_train",
    "engine_plane",
];
// the songs of each mood, a mood with two plays them in turn
const MUSIC = {
    title: ["haupttitel_2"],
    day: ["stadtverkehr_1", "stadtverkehr_2"],
    night: ["nachtlinie_1", "nachtlinie_2"],
    rush: ["ansturm_1", "ansturm_2"],
};
const DEFAULT_VOLUMES = {music: 0.5, effects: 0.7, surroundings: 0.5};
const STORAGE_KEY = "sound";
// seconds a song fades in and out when the mood changes
const MUSIC_FADE = 2.5;
// the same effect again this soon is left out (e.g. many road cells at once)
const REPEAT_MS = 45;

function loadVolumes() {
    try {
        return {...DEFAULT_VOLUMES, ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}")};
    } catch {
        return {...DEFAULT_VOLUMES};
    }
}

class Sound {
    context = null;
    buffers = new Map();
    lastPlayed = new Map();
    mood = null;
    song = null;

    constructor() {
        this.volumes = loadVolumes();
    }

    /**
     * Browsers only play sound after the player did something, so the first click or key starts it.
     */
    unlock() {
        if (this.context != null) {
            if (this.context.state === "suspended") this.context.resume();
            // the browser can refuse the first start of a song, every click tries again until it plays
            if (this.song?.audio.paused && !this.song.fading) this.song.audio.play().catch(() => {});
            return;
        }
        const Context = window.AudioContext ?? window.webkitAudioContext;
        if (Context == null) return;
        this.context = new Context();
        this.channels = {};
        for (const channel of Object.keys(DEFAULT_VOLUMES)) {
            const gain = this.context.createGain();
            gain.gain.value = this.volumes[channel];
            gain.connect(this.context.destination);
            this.channels[channel] = gain;
        }
        if (this.mood != null) this.startSong(this.mood);
    }

    /** Volume 0..1 of "music", "effects" or "surroundings", it is kept in the browser. */
    setVolume(channel, value) {
        this.volumes[channel] = value;
        if (this.channels != null) this.channels[channel].gain.setTargetAtTime(value, this.context.currentTime, 0.05);
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(this.volumes));
        } catch {
            // without storage the volume is only kept until the page is closed
        }
    }

    buffer(name) {
        if (!this.buffers.has(name)) {
            const file = LOOPS.includes(name) ? `/sounds/${name}.wav` : `/sounds/${name}.mp3`;
            this.buffers.set(
                name,
                fetch(file)
                    .then((response) => response.arrayBuffer())
                    .then((data) => this.context.decodeAudioData(data)),
            );
        }
        return this.buffers.get(name);
    }

    /** Loads effects before they are needed, so the first click doesn't wait for the file. */
    preload(names) {
        if (this.context == null) return;
        for (const name of names) this.buffer(name).catch(() => {});
    }

    /**
     * Plays an effect once.
     *
     * @param {string} name - File name in /sounds.
     * @param {Object} [options]
     * @param {number} [options.volume]
     * @param {number} [options.rate] - Speed and pitch, 1 as recorded.
     * @param {string} [options.channel]
     * @returns {{stop: () => void}}
     */
    play(name, {volume = 1, rate = 1, channel = "effects"} = {}) {
        const handle = {stopped: false, source: null};
        handle.stop = () => {
            handle.stopped = true;
            handle.source?.stop();
        };
        if (this.context == null) return handle;
        const now = performance.now();
        if (now - (this.lastPlayed.get(name) ?? 0) < REPEAT_MS) return handle;
        this.lastPlayed.set(name, now);
        this.buffer(name)
            .then((buffer) => {
                if (handle.stopped) return;
                const gain = this.context.createGain();
                gain.gain.value = volume;
                gain.connect(this.channels[channel]);
                const source = this.context.createBufferSource();
                source.buffer = buffer;
                source.playbackRate.value = rate;
                source.connect(gain);
                source.start();
                handle.source = source;
            })
            .catch(() => {});
        return handle;
    }

    /**
     * Starts a loop that runs until it is stopped, at volume 0 unless given. The volume is changed smoothly.
     *
     * @returns {{setVolume: (value: number) => void, stop: () => void}}
     */
    loop(name, {volume = 0, rate = 1, channel = "surroundings"} = {}) {
        const handle = {volume, gain: null, source: null, stopped: false};
        handle.setVolume = (value) => {
            handle.volume = value;
            handle.gain?.gain.setTargetAtTime(value, this.context.currentTime, 0.3);
        };
        handle.setRate = (value) => {
            handle.source?.playbackRate.setTargetAtTime(value, this.context.currentTime, 0.3);
        };
        handle.stop = () => {
            handle.stopped = true;
            handle.source?.stop();
        };
        if (this.context == null) return handle;
        this.buffer(name)
            .then((buffer) => {
                if (handle.stopped) return;
                handle.gain = this.context.createGain();
                handle.gain.gain.value = handle.volume;
                handle.gain.connect(this.channels[channel]);
                handle.source = this.context.createBufferSource();
                handle.source.buffer = buffer;
                handle.source.loop = true;
                handle.source.playbackRate.value = rate;
                handle.source.connect(handle.gain);
                // every loop starts somewhere else, two of the same don't sound like one
                handle.source.start(0, Math.random() * buffer.duration);
            })
            .catch(() => {});
        return handle;
    }

    /**
     * The music for a mood: "title", "day", "night" or "rush". A new mood fades over at once, the songs of the
     * same mood follow one another.
     */
    music(mood) {
        if (mood === this.mood) return;
        this.mood = mood;
        if (this.context != null) this.startSong(mood);
    }

    startSong(mood) {
        const songs = MUSIC[mood];
        // the other one of the mood than last time
        const last = this.song?.mood === mood ? this.song.name : null;
        const name = songs.find((song) => song !== last) ?? songs[0];
        this.fadeOut(this.song);
        const audio = new Audio(`/music/${name}.mp3`);
        const source = this.context.createMediaElementSource(audio);
        const gain = this.context.createGain();
        gain.gain.value = 0;
        gain.gain.setTargetAtTime(1, this.context.currentTime, MUSIC_FADE / 3);
        source.connect(gain);
        gain.connect(this.channels.music);
        const song = {name, mood, audio, gain};
        // a mood with one song repeats it, the others go on with the next one
        audio.loop = songs.length === 1;
        audio.addEventListener("ended", () => {
            if (this.song === song) this.startSong(mood);
        });
        audio.play().catch(() => {});
        this.song = song;
    }

    fadeOut(song) {
        if (song == null) return;
        song.fading = true;
        song.gain.gain.setTargetAtTime(0, this.context.currentTime, MUSIC_FADE / 3);
        setTimeout(() => song.audio.pause(), MUSIC_FADE * 1000);
    }

    /** Volume of the current song 0..1, e.g. at its end on the title screen. */
    fadeSong(value) {
        if (this.song == null || this.song.fading || this.context == null) return;
        this.song.gain.gain.setTargetAtTime(value, this.context.currentTime, 0.1);
    }

    /** Seconds the current song has played, for animations that follow it. */
    get songTime() {
        return this.song?.audio.currentTime ?? 0;
    }
}

export const sound = new Sound();

// the first click, touch or key of the player switches the sound on
for (const type of ["pointerdown", "touchend", "click", "keydown"]) {
    addEventListener(type, () => sound.unlock(), {capture: true});
}
