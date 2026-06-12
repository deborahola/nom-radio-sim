// toolkit library/helper code
// a little JavaScript package that includes some utilities that may be useful for web audio projects

//
// The functionality here is broken into several chunks:
// 1. There are some asynchronous functions to help with loading of audio buffers and the creation
//    of AudioBufferSourceNodes from those buffers.
// 2. There are a couple of visualizers, one for time-domain data (basically, an oscilloscope-view
//    of the data), and one for frequency-domain data (an FFT view).
// 3. A 2D slider, built on HTML 5 Canvas.
// 4. Some utility functions that will load JSON data with a particular set of fields, and then
//    call a callback handler at intervals specified by timestamps in the JSON data.
// 5. An implementation of PriorityQueue.
// 6. A wrapper around the web SpeechSynthesizer class, which provides easier access to basic
//    functionality.
// 7. A SoundQueue class that will load multiple samples for sequential playback.
//

"use strict";

/////////////////////////////////////////////////////////////////////////////////////////
// ASYNCHRONOUS FUNCTIONS TO HELP WITH LOADING AUDIO SAMPLES
//
// Sample loading code. There are two functions here that you can use:
// - loadAudioSample - returns a promise for a decoded audio buffer
// - createSampleNode - returns a promise for an AudioBufferSourceNode
//
// Note that both of these are asynchronous functions, which means that 1) you need
// to preface a call to these functions with "await" in order to await completion
// of the promise, and 2) any function that has await must itself be declared to be async.
//
// Thus, if you use these from the jQuery ready function you should declare it as:
// jQuery(async function($) { ... }
//
// See at the bottom of this file for an example of a ready function in the comments.
//

async function loadAudioSample(ac, url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error("Can't load " + url + ": " + response.status);
  }
  const arrayBuffer = await response.arrayBuffer();
  return await ac.decodeAudioData(arrayBuffer);
}

async function createSampleNode(ac, url) {
  var buffer = await loadAudioSample(ac, url);
  var node = ac.createBufferSource();
  node.buffer = buffer;
  return node;
}

/////////////////////////////////////////////////////////////////////////////////////////
// VISUALIZATION SUPPORT CODE
//
// Credit: some of this code is based on https://davidmatthew.ie/creating-an-oscilloscope-with-javascript/
//
// This section has the visualizer code for both time- and frequency-domain visualizers.
//
// In order to use either of the visualizers, the steps you must take are:
// 1. Put a canvas in your HTML and give it an ID (or class or whatever)
// 2. Call var canvas = setUpCanvas(selector, retinaScaling, width, height.  The parameters are:
//     = selector is a string that'll be passed to JQuery to select the canvas from the HTML.
//     - retinaScaling is a boolean that enables/disables "retina"-style scaling on HiDPI
//       displays.  I think this code should work fine on most platforms by passing "false" here, but
//       if you're running into rendering weirdness you can try setting it to true.
//     - width and height, if zero, will use the full available size, otherwise pass in a desired size.
//    The return canvas will be passed to the below functions to render the visualization.
// 3. Depending on which visualization you want to use, call either drawTimeDomainData() or
//    drawFrequencyDomainData() from inside your app code (typically near the end of your ready
//    function, once everything has been set up).  The parameters to both methods are the same:
//     - analyzer is an analyser node that your code instantiates, and which is plugged into your
//       audio graph.
//     - canvas is the rendering canvas (such as returned by setupCanvas), which will be used for drawing.
//     - dataArray is a Uint8Array, allocated by your code, that will be used to store the time- or
//       frequency-domain data for each visualization pass.
//
// When you call either drawTimeDomainData() or drawFrequencyDomainData(), these functions will install
// themselves as the animation handler for your app, which means they'll be automatically called
// repeatedly to draw each frame of the animation (even if playback is paused or stopped).
//
// If you want to switch visualization types at runtime, be sure to call stopVisualization(), also
// defined here.
//
// The other helper functions here draw the "chrome" (on screen background and labels) for either the
// time- or frequency-domain visualization.
//

let myReq; // keep the last animation frame request, so we can cancel it later if needed

// Call this to stop animation by either visualizer. Calling either drawTimeDomainData() or
// drawFrequencyDomainData() again will restart it.
function stopAnimation() {
  cancelAnimationFrame(myReq);
}

// Pass in a selector (e.g', "#canvas") for the canvas to use for the visualization. retinaScaling is a
// boolean that may enable higher-quality rendering on high-DPI displays.  You can probably just pass 'false'
// here in most cases.  For width and height, pass in a desired size, or zero to fill the browser window.
//
// Retina scaling code based on David Matthew, https://davidmatthew.ie/the-canvas-api-part-3-a-retina-ready-responsive-canvas/
function setupCanvas(selector, retinaScaling, width, height) {
  var canvas = $(selector).get(0);
  canvas.width = width == 0 ? window.innerWidth : width;
  canvas.height = height == 0 ? window.innerHeight : height;
  // Get the pre-scaled width and height; this is the actual screen (or CSS) size of the canvas
  if (retinaScaling) {
    //canvas.width = (width == 0) ? window.innerWidth : width;
    //canvas.height = (height == 0) ? window.innerHeight : height;
    //console.log("Default width=" + canvas.width + ", height=" + canvas.height);
    var pixelRatio = window.devicePixelRatio;
    var sizeOnScreen = canvas.getBoundingClientRect();
    console.log("pixelRatio is " + pixelRatio);
    console.log(
      "sizeOnScreen is " + sizeOnScreen.width + ", " + sizeOnScreen.height,
    );

    // Now set the scaled width and height
    canvas.width = sizeOnScreen.width * pixelRatio;
    canvas.height = sizeOnScreen.height * pixelRatio;
    console.log("New width=" + canvas.width + ", height=" + canvas.height);

    // Shrink back down the canvas CSS size by the pixel ratio, thereby "compressing" it
    canvas.style.width = canvas.width / pixelRatio + "px";
    canvas.style.height = canvas.height / pixelRatio + "px";
    console.log(
      "style width = " +
        canvas.style.width +
        ", style height = " +
        canvas.style.height,
    );
  } else {
    canvas.width = width == 0 ? window.innerWidth : width;
    canvas.height = height == 0 ? window.innerHeight : height;
    console.log("Default width=" + canvas.width + ", height=" + canvas.height);
  }

  var context = canvas.getContext("2d");
  if (retinaScaling) {
    context.scale(pixelRatio, pixelRatio);
  }

  return canvas;
}

function drawTimeDomainChrome(canvas) {
  var context = canvas.getContext("2d");
  // background
  context.fillStyle = "#181818";
  context.fillRect(0, 0, canvas.width, canvas.height);
  // horizontal central axis
  context.strokeStyle = "#33ee55";
  context.setLineDash([]);
  context.beginPath();
  context.moveTo(0, canvas.height / 2);
  context.lineTo(canvas.width, canvas.height / 2);
  context.stroke();
  // peak top and bottom
  const marginSize = Math.round(canvas.height * 0.05);
  context.beginPath();
  context.setLineDash([2, 10]);
  context.moveTo(0, canvas.height - marginSize);
  context.lineTo(canvas.width, canvas.height - marginSize);
  context.stroke();
  context.beginPath();
  context.moveTo(0, marginSize);
  context.lineTo(canvas.width, marginSize);
  context.stroke();
  context.setLineDash([]);
  // text labels
  context.fillStyle = "white";
  // Y baseline at the center of the margin area
  context.fillText("+1.0", 5, marginSize / 2);
  // Y baseline at the center of the margin area + the text height
  const metrics = context.measureText("-1.0");
  context.fillText(
    "-1.0",
    5,
    canvas.height -
      marginSize / 2 +
      metrics.actualBoundingBoxAscent +
      metrics.actualBoundingBoxDescent,
  );
}

function drawFrequencyDomainChrome(canvas) {
  var context = canvas.getContext("2d");
  const marginSize = Math.round(canvas.height * 0.05);
  // background
  context.fillStyle = "#181818";
  context.fillRect(0, 0, canvas.width, canvas.height);
  // baseline
  context.setLineDash([]);
  context.beginPath();
  context.strokeStyle = "#33ee55";
  context.moveTo(0, canvas.height - marginSize);
  context.lineTo(canvas.width, canvas.height - marginSize);
  context.stroke();
  // frequency labels
  context.fillStyle = "white";
  // Rightmost label, 0Hz
  context.fillText("0Hz", 5, canvas.height - marginSize / 2);
  // Leftmost label, sampleRate/2/1000 KHz
  const label1 = (audioContext.sampleRate / 2 / 1000).toFixed(2) + "KHz";
  const metrics1 = context.measureText(label1);
  context.fillText(
    label1,
    canvas.width - metrics1.width - 5,
    canvas.height - marginSize / 2,
  );
  // center label, sampleRate / 2 / 2 / 1000 KHz
  const label2 = (audioContext.sampleRate / 2 / 1000 / 2).toFixed(1) + "KHz";
  const metrics2 = context.measureText(label2);
  context.fillText(
    label2,
    canvas.width / 2 - metrics2.width / 2,
    canvas.height - marginSize / 2,
  );
  // One quarter label
  const label3 = (audioContext.sampleRate / 2 / 1000 / 4).toFixed(1) + "KHz";
  const metrics3 = context.measureText(label3);
  context.fillText(
    label3,
    canvas.width / 4 - metrics3.width / 2,
    canvas.height - marginSize / 2,
  );
  // Three quarters label
  const label4 =
    (((audioContext.sampleRate / 2 / 1000) * 3) / 4).toFixed(1) + "KHz";
  const metrics4 = context.measureText(label4);
  context.fillText(
    label4,
    (canvas.width / 4) * 3 - metrics4.width / 2,
    canvas.height - marginSize / 2,
  );

  // vertical spacer lines
  context.strokeStyle = "white";
  context.setLineDash([2, 10]);
  context.moveTo(canvas.width / 2, 0);
  context.lineTo(canvas.width / 2, canvas.height - marginSize);
  context.stroke();
  context.moveTo(canvas.width / 4, 0);
  context.lineTo(canvas.width / 4, canvas.height - marginSize);
  context.stroke();
  context.moveTo((canvas.width / 4) * 3, 0);
  context.lineTo((canvas.width / 4) * 3, canvas.height - marginSize);
  context.stroke();
  context.setLineDash([]);
}

function drawTimeDomainData(analyzer, canvas, dataArray) {
  var context = canvas.getContext("2d");
  // We have a 5% top and bottom margin and scale the Y values to be within this range
  const marginSize = Math.round(canvas.height * 0.05);

  analyzer.getByteTimeDomainData(dataArray);
  var segmentWidth = canvas.width / analyzer.frequencyBinCount;
  context.fillRect(0, 0, canvas.width, canvas.height);
  drawTimeDomainChrome(canvas, context);
  context.beginPath();
  context.moveTo(-100, canvas.height / 2);
  for (let i = 1; i < analyzer.frequencyBinCount; i++) {
    var x = i * segmentWidth;
    var v = dataArray[i] / 128.0;
    var y = (v * (canvas.height - 2 * marginSize)) / 2 + marginSize;
    context.lineTo(x, y);
  }
  context.lineTo(canvas.width + 100, canvas.height / 2);
  context.stroke();

  // Note the method we're using here of setting up our animation frame handler. The definition for
  // such a handler takes a function with only a timestamp as parameter. To keep from having to
  // rely on global variables for the analyzer, etc., we bind the handler to an anonymous function
  // that calls draw...() with the correct parameters. Same pattern is used for the frequency drawer.
  myReq = requestAnimationFrame(function (timestamp) {
    drawTimeDomainData(analyzer, canvas, dataArray);
  });
}

function drawFrequencyDomainData(analyzer, canvas, dataArray) {
  var context = canvas.getContext("2d");
  const marginSize = Math.round(canvas.height * 0.05);

  analyzer.getByteFrequencyData(dataArray);
  drawFrequencyDomainChrome(canvas, context);

  var multiplier = analyzer.frequencyBinCount / canvas.width;

  for (var i = 0; i < canvas.width; i++) {
    var binNumber = Math.round(i * multiplier);
    var value = dataArray[binNumber];
    var scaler = canvas.height / 255;

    context.beginPath();
    context.moveTo(i, canvas.height - marginSize - 1);
    context.lineTo(
      i,
      canvas.height - marginSize - 1 - Math.round(value * scaler),
    );
    context.strokeStyle = "green";
    context.stroke();
  }

  myReq = requestAnimationFrame(function (timestamp) {
    drawFrequencyDomainData(analyzer, canvas, dataArray);
  });
}

/////////////////////////////////////////////////////////////////////////////////////////
// SLIDER2D
//
// This is a quick-and-dirty re-creation of the ControlP5 Slider2D, built on HTML 5 Canvas.
//
// To use it, in your HTML code include something like the following:
//   <canvas id="slider2d" width="300" height="300"></canvas>
// Then, in JavaScript, call createSlider2D, passing the selector name
// and a callback function. For example:
//    var slider2D = createSlider2D("#slider2d", function(x, y) {
//        console.log("Slider2D moved to " + x + "," + y);
//    })
//
const SLIDER2D_THUMB_SIZE = 10;

function createSlider2D(selector, callback) {
  let slider2d = {};
  slider2d.sliderCanvas = $(selector).get(0);
  slider2d.callback = callback;
  slider2d.selector = selector;
  slider2d.width = slider2d.sliderCanvas.width;
  slider2d.height = slider2d.sliderCanvas.height;
  console.log(
    "Found selector; width=" + slider2d.width + ", height=" + slider2d.height,
  );
  slider2d.inDrag = false;
  slider2d.context = slider2d.sliderCanvas.getContext("2d");

  slider2d.drawBackground = function () {
    slider2d.context.fillStyle = "snow";
    slider2d.context.fillRect(0, 0, slider2d.width, slider2d.height);
  };
  slider2d.drawThumb = function (x, y) {
    // keep track of current thumb position
    slider2d.thumbX = x;
    slider2d.thumbY = y;

    // draw the thumb, centered around the coords
    slider2d.context.beginPath();
    slider2d.context.moveTo(x, 0);
    slider2d.context.lineTo(x, this.height);
    slider2d.context.moveTo(0, y);
    slider2d.context.lineTo(this.width, y);

    // draw guidelines
    slider2d.context.stroke();
    slider2d.context.fillStyle = "red";
    slider2d.context.fillRect(
      x - SLIDER2D_THUMB_SIZE / 2,
      y - SLIDER2D_THUMB_SIZE / 2,
      SLIDER2D_THUMB_SIZE,
      SLIDER2D_THUMB_SIZE,
    );

    // draw coordinate text
    slider2d.context.font = "12px sans serif";
    slider2d.context.fillStyle = "gray";
    slider2d.context.fillText("X=" + x + ", Y=" + y, 5, this.height - 10);
  };
  slider2d.drawBorders = function () {
    slider2d.context.fillStyle = "black";
    slider2d.context.beginPath();
    slider2d.context.rect(0, 0, this.width, this.height);
    slider2d.context.stroke();
  };
  slider2d.inThumb = function (x, y) {
    return (
      x >= slider2d.thumbX - SLIDER2D_THUMB_SIZE / 2 &&
      x <= slider2d.thumbX + SLIDER2D_THUMB_SIZE / 2 &&
      y >= slider2d.thumbY - SLIDER2D_THUMB_SIZE / 2 &&
      y <= slider2d.thumbY + SLIDER2D_THUMB_SIZE / 2
    );
  };
  slider2d.handleMouseDown = function (e) {
    if (slider2d.inThumb(e.offsetX, e.offsetY)) {
      slider2d.inDrag = true;
    }
  };
  slider2d.handleMouseUp = function (e) {
    slider2d.inDrag = false;
  };
  slider2d.handleMouseMove = function (e) {
    if (slider2d.inDrag) {
      slider2d.drawBackground(slider2d.width, slider2d.height);
      slider2d.drawThumb(e.offsetX, e.offsetY, slider2d.width, slider2d.height);
      slider2d.drawBorders(slider2d.width, slider2d.height);
      slider2d.callback(e.offsetX, e.offsetY);
    }
  };

  slider2d.drawBackground();
  slider2d.drawThumb(slider2d.width / 2, slider2d.height / 2);
  slider2d.drawBorders();

  // **** Need a pattern to use methods as event handlers. These can't refer to any instance data
  // or methods, no access to 'this'
  slider2d.sliderCanvas.addEventListener("mousedown", slider2d.handleMouseDown);
  slider2d.sliderCanvas.addEventListener("mouseup", slider2d.handleMouseUp);
  slider2d.sliderCanvas.addEventListener("mousemove", slider2d.handleMouseMove);

  return slider2d;
}

/////////////////////////////////////////////////////////////////////////////////////////
// JSON-BASED EVENT DISPATCH CODE
//
// This section contains a set of utility functions that may be useful in the project.
// Call createJSONNotifier when you want to load and schedule a set of
// timestamped JSON events. Begin by calling the (async) function loadJSONData, passing
// a URL that points to the data. This will parse the data and return a structured JSON
// object, allowing you to view/change if  needed.
//
// Then, to schedule notifications (that is, callbacks at the indicated timestamps),
// call scheduleJSONNotifications, passing 1) the result of loadJSONData (or other
// structured JSON data with the right fields), and 2) a callback handler.
//
// The handler will be called at the appropriate timestamp, with two values passed to it:
// the JSON object associated with the notification, and the ID of the timer associated with
// this call.  (You're unlikely to need the latter.)
//
// You can also call cancelNotification(), passing a timer ID, or -- more usefully --
// cancelAllNotifications(), to completely halt processing of the currently loaded set of
// notifications.
//
// You can then reload and reschedule notifications in the future if needed.
//
// Note that calling scheduleJSONNotifications when a set of notifications is already
// loaded will replace and cancel the existing set.
//

function createJSONNotifier() {
  var jsonNotifier = {};

  jsonNotifier.currentTimeouts = [];

  jsonNotifier.loadJSONData = async function (url) {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error("Can't load " + url + ": " + response.statusText);
    }
    const json = await response.json();
    console.log("Loaded " + json.length + " JSON elements");
    return json;
  };

  jsonNotifier.scheduleJSONNotifications = function (json, handler) {
    jsonNotifier.cancelAllNotifications();

    for (var i = 0; i < json.length; i++) {
      let data = json[i];
      data.toString = function () {
        var s = data.type;
        s += "(" + data.timestamp + ") ";
        s += "[" + data.priority + "] ";
        s += "Sender: " + data.sender + ". ";
        if (Object.hasOwn(data, "message")) {
          s += data.message;
        }
        return s;
      };
      data.print = function () {
        console.log(data.toString());
      };

      console.log(
        "Scheduling " + i + " for " + data.timestamp + ": " + data.toString(),
      );
      // setTimeout schedules the passed function to run at the indicated timestamp; it returns an int
      // that uniquely id's the timer created by this call.
      let timerID = setTimeout(function () {
        handler(data, timerID);
      }, data.timestamp);

      jsonNotifier.currentTimeouts.push(timerID);
    }
  };

  // Being lazy and not removing cleared timeouts from the currentTimeouts array... if we call
  // clearTimeout on a bogus ID it just ignores it.
  jsonNotifier.cancelAllNotifications = function () {
    for (var i = 0; i < jsonNotifier.currentTimeouts.length; i++) {
      jsonNotifier.cancelNotification(jsonNotifier.currentTimeouts[i]);
    }
    jsonNotifier.currentTimeouts = [];
  };
  jsonNotifier.cancelNotification = function (id) {
    clearTimeout(id);
  };

  return jsonNotifier;
}

/////////////////////////////////////////////////////////////////////////////////////////
//
// PRIORITY QUEUE IMPLEMENTATION
//
// class QElement {
//     constructor(element, priority) {
//         this.element = element;
//         this.priority = priority;
//     }
// }
//
// This is an inefficient (but workable) version of the Java PriorityQueue class. Objects are assumed to have
// a "priority" attribute, and objects are enqueued in priority order as they're added. Taking objects off the
// queue thus returns them in priority order. If multiple objects have the same priority an arbitrary one will
// be returned.
//

function createPriorityQueue() {
  var priorityQueue = {};

  priorityQueue.items = []; // should use a heap if we wanted to be efficient...

  // add an element to the queue based on priority
  priorityQueue.enqueue = function (element) {
    var contains = false;

    if (!Object.hasOwn(element, "priority")) {
      throw new Error("Object " + element + " has no priority attribute");
    }

    for (let i = 0; i < priorityQueue.items.length; i++) {
      if (priorityQueue.items[i].priority > element.priority) {
        // Once the correct location is found it is
        // enqueued
        priorityQueue.items.splice(i, 0, element);
        contains = true;
        break;
      }
    }

    // End of the queue if highest priority
    if (!contains) {
      priorityQueue.items.push(element);
    }
  };

  // Remove the next element from the queue. Returns undefined if the queue is empty.
  priorityQueue.dequeue = function () {
    if (priorityQueue.isEmpty()) {
      return undefined;
    }
    return priorityQueue.items.shift();
  };

  // returns the highest priority element in the queue without removing it. If multiple items have
  // the same (high) priority, an arbitrary one is returned.
  // returns undefined if the queue is empty.
  priorityQueue.front = function () {
    if (priorityQueue.isEmpty()) {
      return undefined;
    }
    return priorityQueue.items[0];
  };

  // returns the lowest priority element in the queue without removing it. If multiple items have the
  // same (low) priority, an arbitrary one is returned.
  // returns undefined if the queue is empty.
  priorityQueue.back = function () {
    if (priorityQueue.isEmpty()) {
      return undefined;
    }
    return priorityQueue.items[priorityQueue.items.length - 1];
  };

  priorityQueue.isEmpty = function () {
    return priorityQueue.items.length == 0;
  };

  priorityQueue.stringify = function () {
    let str = "";
    for (let i = 0; i < priorityQueue.items.length; i++)
      str += JSON.stringify(priorityQueue.items[i]) + " ";
    return str;
  };

  return priorityQueue;
}

/////////////////////////////////////////////////////////////////////////////////////////
// SPEECH SYNTHESIS HELPER/WRAPPER CODE
//
// This code provides a nicer interface to the speech synthesizer. Call createSpeechSynthesisHelper
// to get started. Functions  on it let you get/set the current voice,
// examine the current set of voices, and change rate/pitch.
// The speak() function speaks the provided text in the current voice/rate/pitch and
// returns an instance of SpeechSynthesisUtterance, which can be used to provide
// more fine-grained control (such as getting a notification when the speech is complete,
// or to cancel the utterance.
//
// If you want to access features of the synthesizer beyond what's provided here,
// use getSynth() get get access to the underlying SpeechSynthesizer object.
//
// Note that the set of voices available to the synth may change over time, and also
// seems to load asynchronously. This helper class will update if the set changes, but it
// means that not all voices may be known/available immediately after instantiating the
// helper. For this reason, its good to instantiate this when your code starts, and then
// use it (later) to set voices, etc.
//

function createSpeechSynthesisHelper() {
  var ssh = {};
  ssh.synth = window.speechSynthesis;
  ssh.voices = [];
  ssh.voice = null;
  ssh.rate = 1.0;
  ssh.pitch = 1.0;

  ssh.getSynth = function () {
    return ssh.synth;
  };

  // Note that the set of voices may change. It also seems to load asynchronously, so this
  // tracks when voices change and updates the list.
  ssh.populateVoiceList = function () {
    //console.log("populateVoiceList");
    ssh.voices = [];
    //this.voice = null;
    var prePruned = ssh.synth.getVoices();
    var pruned = [];
    for (var v of prePruned) {
      if (v.lang == "en-US") {
        pruned.push(v);
        if (v.default && ssh.voice == null) {
          ssh.voice = v; // pre-initialize the default voice
          console.log("*** Set default voice to " + v.name);
        }
      }
    }
  };

  ssh.getVoices = function () {
    return ssh.voices;
  };

  ssh.setVoice = function (v) {
    ssh.voice = v;
  };
  ssh.getVoice = function () {
    return ssh.voice;
  };
  ssh.setVoiceByName = function (name) {
    var prePruned = ssh.synth.getVoices();
    for (var v of prePruned) {
      if (v.name == name) {
        ssh.voice = v; // pre-initialize the default voice
        console.log("*** Voice changed to " + v.name);
      }
    }
  };
  // Generally between 0.5 and 2.0
  ssh.setPitch = function (p) {
    ssh.pitch = p;
  };
  ssh.getPitch = function () {
    return ssh.pitch;
  };
  // Generally between 0.5 and 2.0
  ssh.setRate = function (r) {
    ssh.rate = r;
  };
  ssh.getRate = function () {
    return ssh.rate;
  };

  // Begin speaking the passed text. This method returns an instance of SpeechSynthesisUtterance, which has
  // some useful event handlers (e.g., you can be notified when the speech has stopped, is paused, when it reaches
  // a word or sentence boundary, etc.)
  ssh.speak = function (text) {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = ssh.voice;
    utterance.pitch = ssh.pitch;
    utterance.rate = ssh.rate;
    ssh.synth.speak(utterance);
    return utterance;
  };

  ssh.populateVoiceList();
  ssh.synth.onvoiceschanged = ssh.populateVoiceList();

  return ssh;
}

/////////////////////////////////////////////////////////////////////////////////////////
//
// HELPER TO LOAD AND PLAY MULTIPLE SOUNDS.
//
// Helper to load and play multiple sounds.  Call createSoundQueue() to get started.
// Call (async) loadSoundQueue() with a list of URLs and the audio context. Next, calling
// playSoundQueue() plays each in order, starting one when the previous has ended. You can
// pass a finalHandler callback to be notified when the last one is done.
//

function createSoundQueue() {
  var sq = {};

  sq.soundQueue = null; // queue of decoded buffers
  sq.currentQueueNode = null;

  sq.loadSoundQueue = async function (ac, urls) {
    var returnBuffers = [];
    for (var i = 0; i < urls.length; i++) {
      const response = await fetch(urls[i]);
      console.log("fetched " + urls[i]);
      if (!response.ok) {
        throw new Error("Can't load " + urls[i] + ": " + response.status);
      }
      const arrayBuffer = await response.arrayBuffer();
      returnBuffers.push(await ac.decodeAudioData(arrayBuffer));
    }
    //return returnBuffers;
    sq.soundQueue = returnBuffers;
  };

  sq.playSoundQueue = function (ac, dest, finalHandler) {
    if (sq.soundQueue == null || sq.soundQueue.length == 0) {
      console.log("Empty sound queue, nothing to play");
      return;
    }

    sq.currentQueueNode = ac.createBufferSource();
    sq.currentQueueNode.buffer = this.soundQueue.shift();
    sq.currentQueueNode.connect(dest);

    if (sq.soundQueue.length != 0) {
      // If there are more things in the queue after this one, use
      // playSoundQueue as the handler to play the next one once this
      // one is done.
      sq.currentQueueNode.addEventListener("ended", () => {
        sq.playSoundQueue(ac, dest, finalHandler);
      });
    } else {
      // If it's the last thing in the queue, call finalHandler when
      // it's done.
      sq.currentQueueNode.addEventListener("ended", finalHandler);
    }
    sq.currentQueueNode.start(ac.currentTime); //////TODO: Could just use the timestamps to queue up a bunch of stuff
    console.log("Starting playback");
  };

  return sq;
}

/////////////////////////////////////////////////////////////////////////////////////////
//
// A starter example of how to write a jQuery "ready" function if using the loader code above.
// (Don't uncomment this code - only want one ready function and it should be in the app)
//
/*
        jQuery(async function($) {
            console.log("setting up graph");
            // call createSampleNode asynchronously. This loads the desired sample and awaits the creation of an
            // AudioBufferSourceNode.
            var audioContext = new AudioContext();
            var node = await createSampleNode(audioContext,"sounds/intermission.wav");

            // Alternatively, you could load just the buffer and use it to create an AudioBufferSourceNode, like
            // the following:
            //var buffer = await loadAudioSample(audioContext,"sounds/intermission.wav");
            //var node = audioContext.createBufferSource();
            //node.buffer = buffer;

            node.loop = true;
            var gain = audioContext.createGain();
            node.connect(gain);
            gain.connect(audioContext.destination);

            // Example of connecting a jQuery button handler back to the HTML.
            $("#button").on("click", function() {
                console.log("clicked")
                node.start();
            })
        })
         */
