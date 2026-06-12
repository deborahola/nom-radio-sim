"use strict";

let simulatorRunning = false;

let audioContext;
let jsonNotifier;
let speechSynthesizer;
let currentContext = 'workingout';
let currentStream = '1';
let activeFilters = {
    'Tweet': true,
    'Email': true,
    'TextMessage': true,
    'PhoneCall': true,
    'VoiceMail': true
};

let masterGain;
let speechGain;
let backgroundGain;
let notificationGain;
let backgroundSource = null;
let notificationQueue;
let playing = false;
let notificationCount = 0;

let soundBuffers = {};
let backgroundBuffers = {};

const contextSettings = {
    'workingout': {
        backgroundVolume: 0.4,
        notificationVolume: 0.8,
        speechEnabled: true,
        speechRate: 1.1,
        filterType: 'highpass',
        filterFreq: 200,
        priorityThreshold: 1
    },
    'walking': {
        backgroundVolume: 0.3,
        notificationVolume: 0.6,
        speechEnabled: false,
        speechRate: 1.0,
        filterType: 'bandpass',
        filterFreq: 500,
        priorityThreshold: 2
    },
    'socializing': {
        backgroundVolume: 0.2,
        notificationVolume: 0.3,
        speechEnabled: false,
        speechRate: 0.9,
        filterType: 'lowpass',
        filterFreq: 1000,
        priorityThreshold: 3
    },
    'presenting': {
        backgroundVolume: 0.1,
        notificationVolume: 0.2,
        speechEnabled: false,
        speechRate: 0.8,
        filterType: 'notch',
        filterFreq: 800,
        priorityThreshold: 4
    }
};

// The ready function
jQuery(async function($) {
    console.log("Web page loaded, and ready to go!");

    audioContext = new AudioContext();

    jsonNotifier = createJSONNotifier();
    speechSynthesizer = createSpeechSynthesisHelper();
    notificationQueue = createPriorityQueue();

    createAudioGraph();

    await loadAllAudioSamples();

    setupEventHandlers();

    $("#currentContext").text(formatContextName('workingout'));
});

function createAudioGraph() {
    masterGain = audioContext.createGain();
    masterGain.gain.value = 0.7;

    backgroundGain = audioContext.createGain();
    backgroundGain.gain.value = 0.4;

    notificationGain = audioContext.createGain();
    notificationGain.gain.value = 0.8;

    speechGain = audioContext.createGain();
    speechGain.gain.value = 0.8;

    const contextFilter = audioContext.createBiquadFilter();
    contextFilter.type = 'highpass';
    contextFilter.frequency.value = 200;

    backgroundGain.connect(contextFilter);
    notificationGain.connect(contextFilter);
    speechGain.connect(contextFilter);
    contextFilter.connect(masterGain);
    masterGain.connect(audioContext.destination);

    window.contextFilter = contextFilter;
}

async function loadAllAudioSamples() {
    try {
        const backgroundSounds = [
            { key: 'workingout', url: 'sounds/workingout.mp3' },
            { key: 'walking', url: 'sounds/walking.mp3' },
            { key: 'socializing', url: 'sounds/socializing.mp3' },
            { key: 'presenting', url: 'sounds/presenting.mp3' }
        ];

        const notificationSounds = [
            { key: 'tweet', url: 'sounds/tweet_chirp.mp3' },
            { key: 'email', url: 'sounds/email_paper.mp3' },
            { key: 'text', url: 'sounds/text_bubble.mp3' }
        ];

        for (const sound of backgroundSounds) {
            try {
                backgroundBuffers[sound.key] = await loadAudioSample(audioContext, sound.url);
                console.log(`Loaded background sound: ${sound.key}`);
            } catch (error) {
                console.warn(`Could not load ${sound.key}: ${error.message}`);
            }
        }

        for (const sound of notificationSounds) {
            try {
                soundBuffers[sound.key] = await loadAudioSample(audioContext, sound.url);
                console.log(`Loaded notification sound: ${sound.key}`);
            } catch (error) {
                console.warn(`Could not load ${sound.key}: ${error.message}`);
            }
        }

        console.log("All audio samples loaded successfully!!!! Yay :)");

    } catch (error) {
        console.error("Error loading audio files/samples:", error);
        alert("Failed to load audio sample.  :(  Check the console for details.");
        return;
    }
}

function setupEventHandlers() {
    $("#startSimulatorButton").on("click", function() {
        startSimulator();
    });

    $("#stopSimulatorButton").on("click", function() {
        stopSimulator();
    });

    $("#contextForm").on("change", function() {
        const context = $("input[name=context]:checked").val();
        updateContext(context);
    });

    $("#loadStreamButton").on("click", async function() {
        const stream = $("input[name=stream]:checked").val();
        await loadEventStream(stream);
    });

    $("#stopAllButton").on("click", function() {
        stopAllNotifications();
    });

    $("#filterForm").on("change", function() {
        updateFilters();
    });

    $("#masterVolume").on("input", function() {
        const volume = $(this).val() / 100;
        if (masterGain) {
            masterGain.gain.value = volume;
        }
        $("#masterVolumeValue").text($(this).val() + "%");
    });

    $("#speechVolume").on("input", function() {
        const volume = $(this).val() / 100;
        if (speechGain) {
            speechGain.gain.value = volume;
        }
        $("#speechVolumeValue").text($(this).val() + "%");
    });
}

function updateContext(context) {
    currentContext = context;
    const settings = contextSettings[context];

    if (simulatorRunning) {
        playBackgroundSound(context);
    }

    if (window.contextFilter) {
        window.contextFilter.type = settings.filterType;
        window.contextFilter.frequency.value = settings.filterFreq;
    }

    backgroundGain.gain.value = settings.backgroundVolume;
    notificationGain.gain.value = settings.notificationVolume;

    $("#currentContext").text(formatContextName(context));
    $("#statusDisplay").addClass("highlight");
    setTimeout(() => $("#statusDisplay").removeClass("highlight"), 1000);
}

function playBackgroundSound(context) {
    if (!simulatorRunning) {
        return;
    }

    if (backgroundSource) {
        backgroundSource.stop();
        backgroundSource = null;
    }

    const buffer = backgroundBuffers[context];
    if (buffer) {
        backgroundSource = audioContext.createBufferSource();
        backgroundSource.buffer = buffer;
        backgroundSource.loop = true;
        backgroundSource.connect(backgroundGain);
        backgroundSource.start();
    }
}

async function loadEventStream(streamNumber) {
    try {
        if (!simulatorRunning) {
            alert("Please start the simulator first!");
            return;
        }

        jsonNotifier.cancelAllNotifications();
        stopAllNotifications();

        notificationCount = 0;
        $("#notificationCount").text("0");
        $("#lastNotification").text("Loading stream...");

        const data = await jsonNotifier.loadJSONData(`json/ExampleData_${streamNumber}.json`);

        jsonNotifier.scheduleJSONNotifications(data, handleNotification);

        currentStream = streamNumber;
        $("#currentStream").text(streamNumber);
        $("#statusDisplay").addClass("highlight");
        setTimeout(() => $("#statusDisplay").removeClass("highlight"), 1000);

    } catch (error) {
        console.error("Error loading event stream:", error);
        $("#lastNotification").text(`Error: ${error.message}`);
        alert(`Could not load stream ${streamNumber}.`);
    }
}

function updateFilters() {
    const checkboxes = $("#filterForm input[type=checkbox]");

    checkboxes.each(function() {
        const type = $(this).val();
        const isChecked = $(this).is(":checked");
        activeFilters[type] = isChecked;
    });

    const activeTypes = Object.keys(activeFilters).filter(type => activeFilters[type]);
    $("#activeFilters").text(activeTypes.length === 5 ? "All" : activeTypes.length > 0 ? activeTypes.join(", ") : "None");
}

function handleNotification(data, timerID) {
    if (!simulatorRunning) {
        return;
    }

    if (!activeFilters[data.type]) {
        return;
    }

    const settings = contextSettings[currentContext];
    if (data.priority < settings.priorityThreshold) {
        return;
    }

    notificationQueue.enqueue(data);

    processNotificationQueue();
}

function processNotificationQueue() {
    if (notificationQueue.isEmpty() || playing || !simulatorRunning) {
        return;
    }

    playing = true;

    const data = notificationQueue.dequeue();

    playNotification(data);

    notificationCount++;
    $("#notificationCount").text(notificationCount);
    $("#lastNotification").text(`${data.type} from ${data.sender}`);
    $("#statusDisplay").addClass("highlight");
    setTimeout(() => $("#statusDisplay").removeClass("highlight"), 1000);
}

function playNotification(data) {
    const settings = contextSettings[currentContext];

    switch(data.type) {
        case 'Tweet':
            playTweetNotification(data, settings);
            break;

        case 'Email':
            playEmailNotification(data, settings);
            break;

        case 'TextMessage':
            playTextNotification(data, settings);
            break;

        case 'PhoneCall':
            playPhoneNotification(data, settings);
            break;

        case 'VoiceMail':
            playVoicemailNotification(data, settings);
            break;
    }
}

function playTweetNotification(data, settings) {
    playSound('tweet', {
        volume: 0.6 + (data.priority * 0.1),
        rate: 1.0 + (data.retweets / 10000)
    });

    if (settings.speechEnabled && data.priority >= 3) {
        setTimeout(() => {
            speakText(`Tweet from ${data.sender}: ${data.message.substring(0, 50)}...`, settings);
        }, 500);
    }

    setTimeout(() => { playing = false; processNotificationQueue(); }, 2000);
}

function playEmailNotification(data, settings) {
    playSound('email', {
        volume: 0.5 + (data.priority * 0.1),
        rate: 1.0
    });

    setTimeout(() => {
        playContentTone(data.contentSummary, data.priority);
    }, 300);

    if (settings.speechEnabled && data.priority >= 3) {
        setTimeout(() => {
            speakText(`Email from ${data.sender}: ${data.message}`, settings);
        }, 1000);
    }

    setTimeout(() => { playing = false; processNotificationQueue(); }, 3000);
}

function playTextNotification(data, settings) {
    const popCount = Math.min(data.priority, 3);

    for (let i = 0; i < popCount; i++) {
        setTimeout(() => {
            playSound('text', {
                volume: 0.4 + (data.priority * 0.1),
                rate: 1.0 + (i * 0.2)
            });
        }, i * 200);
    }

    if (settings.speechEnabled && data.priority >= 4) {
        setTimeout(() => {
            speakText(`Text from ${data.sender}: ${data.message}`, settings);
        }, popCount * 200 + 500);
    }

    setTimeout(() => { playing = false; processNotificationQueue(); }, popCount * 200 + 2000);
}

function playPhoneNotification(data, settings) {
    const ringCount = data.priority;

    for (let i = 0; i < ringCount; i++) {
        setTimeout(() => {
            playSound('phone', {
                volume: 0.7 + (data.priority * 0.1),
                rate: 1.0
            });
        }, i * 1000);
    }

    if (settings.speechEnabled && data.priority >= 3) {
        setTimeout(() => {
            speakText(`Call from ${data.sender}`, settings);
        }, ringCount * 1000 + 500);
    }

    setTimeout(() => { playing = false; processNotificationQueue(); }, ringCount * 1000 + 2000);
}

function playVoicemailNotification(data, settings) {
    playSound('voicemail', {
        volume: 0.5 + (data.priority * 0.1),
        rate: 1.0
    });

    if (settings.speechEnabled && data.priority >= 2) {
        setTimeout(() => {
            speakText(`Voicemail from ${data.sender}: ${data.message}`, settings);
        }, 500);
    }

    setTimeout(() => { playing = false; processNotificationQueue(); }, 3000);
}

function playSound(soundKey, options = {}) {
    if (!simulatorRunning) return null;

    const buffer = soundBuffers[soundKey];
    if (!buffer) {
        return;
    }

    const source = audioContext.createBufferSource();
    source.buffer = buffer;

    const gainNode = audioContext.createGain();
    gainNode.gain.value = options.volume || 0.5;

    if (options.rate) {
        source.playbackRate.value = options.rate;
    }

    source.connect(gainNode);
    gainNode.connect(notificationGain);
    source.start();

    return source;
}

function playContentTone(contentSummary, priority) {
    const oscillator = audioContext.createOscillator();
    const gainNode = audioContext.createGain();

    let frequency;
    switch(contentSummary) {
        case 1: // +
            frequency = 523.25;
            break;
        case 2: // neutral
            frequency = 392.00;
            break;
        case 3: // -
            frequency = 311.13;
            break;
        default:
            frequency = 440.00;
    }

    oscillator.frequency.value = frequency;
    oscillator.type = 'sine';

    gainNode.gain.value = 0.2 + (priority * 0.1);

    const now = audioContext.currentTime;
    gainNode.gain.setValueAtTime(0, now);
    gainNode.gain.linearRampToValueAtTime(gainNode.gain.value, now + 0.1);
    gainNode.gain.exponentialRampToValueAtTime(0.001, now + 0.5);

    oscillator.connect(gainNode);
    gainNode.connect(notificationGain);
    oscillator.start();
    oscillator.stop(now + 0.5);
}

function speakText(text, settings) {
    if (!simulatorRunning) {
        return;
    }

    if (!settings.speechEnabled) {
        return;
    }

    const utterance = new SpeechSynthesisUtterance(text);

    utterance.rate = settings.speechRate;
    utterance.pitch = 1.0;
    utterance.volume = 0.8;

    const voices = speechSynthesis.getVoices();
    if (voices.length > 0) {
        utterance.voice = voices[0];
    }

    speechSynthesis.speak(utterance);
}

function stopAllNotifications() {
    jsonNotifier.cancelAllNotifications();
    notificationQueue = createPriorityQueue();
    playing = false;

    $("#lastNotification").text("All notifications stopped");
    $("#statusDisplay").addClass("highlight");
    setTimeout(() => $("#statusDisplay").removeClass("highlight"), 1000);
}

function formatContextName(context) {
    if (context === "workingout") {
        return "Working Out";
    }
    return context.charAt(0).toUpperCase() + context.slice(1);
}

function startSimulator() {
    if (simulatorRunning) return;

    if (audioContext.state === 'suspended') {
        audioContext.resume().then(() => {

            playBackgroundSound(currentContext);

            $("#startSimulatorButton").prop("disabled", true);
            $("#stopSimulatorButton").prop("disabled", false);

            simulatorRunning = true;
            $("#lastNotification").text("Simulator started");
            $("#statusDisplay").addClass("highlight");
            setTimeout(() => $("#statusDisplay").removeClass("highlight"), 1000);

        }).catch(error => {
            console.error("Error resuming audio context:", error);
        });
    } else {
        playBackgroundSound(currentContext);

        $("#startSimulatorButton").prop("disabled", true);
        $("#stopSimulatorButton").prop("disabled", false);

        simulatorRunning = true;
        $("#lastNotification").text("Simulator started");
        $("#statusDisplay").addClass("highlight");
        setTimeout(() => $("#statusDisplay").removeClass("highlight"), 1000);

    }
}

function stopSimulator() {
    if (!simulatorRunning) return;

    stopAllNotifications();

    if (backgroundSource) {
        backgroundSource.stop();
        backgroundSource = null;
    }

    if (audioContext.state === 'running') {
        audioContext.suspend().then(() => {

            $("#startSimulatorButton").prop("disabled", false);
            $("#stopSimulatorButton").prop("disabled", true);

            simulatorRunning = false;
            $("#lastNotification").text("Simulator stopped");
            $("#statusDisplay").addClass("highlight");
            setTimeout(() => $("#statusDisplay").removeClass("highlight"), 1000);

        });
    } else {
        $("#startSimulatorButton").prop("disabled", false);
        $("#stopSimulatorButton").prop("disabled", true);

        simulatorRunning = false;
        $("#lastNotification").text("Simulator stopped");
        $("#statusDisplay").addClass("highlight");
        setTimeout(() => $("#statusDisplay").removeClass("highlight"), 1000);

    }
}