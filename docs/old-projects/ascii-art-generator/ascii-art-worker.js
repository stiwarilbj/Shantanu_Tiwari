const CHUNK_ROWS = 12;
const cancelledJobs = new Set();
let activeJobId = null;
let pendingJob = null;

const bayerMatrix4x4 = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5]
];
const bayerSize = 4;
const bayerFactor = 1 / (bayerSize * bayerSize);
const bayerThresholdScale = 30;
const sobelKernelX = [
    [-1, 0, 1],
    [-2, 0, 2],
    [-1, 0, 1]
];
const sobelKernelY = [
    [-1, -2, -1],
    [0, 0, 0],
    [1, 2, 1]
];

self.onmessage = event => {
    const message = event.data;
    if (!message) return;

    if (message.type === 'cancel') {
        if (message.jobId === activeJobId) cancelledJobs.add(message.jobId);
        if (pendingJob?.jobId === message.jobId) {
            pendingJob = null;
            self.postMessage({ type: 'cancelled', jobId: message.jobId });
        }
        return;
    }

    if (message.type !== 'process') return;
    if (pendingJob) self.postMessage({ type: 'cancelled', jobId: pendingJob.jobId });
    pendingJob = message;
    if (activeJobId !== null) cancelledJobs.add(activeJobId);
    else runPendingJob();
};

async function runPendingJob() {
    if (activeJobId !== null || !pendingJob) return;
    const job = pendingJob;
    pendingJob = null;
    activeJobId = job.jobId;

    try {
        const ascii = await convertImageToAscii(job);
        if (cancelledJobs.has(job.jobId)) {
            self.postMessage({ type: 'cancelled', jobId: job.jobId });
        } else {
            self.postMessage({ type: 'complete', jobId: job.jobId, ascii });
        }
    } catch (error) {
        if (cancelledJobs.has(job.jobId)) {
            self.postMessage({ type: 'cancelled', jobId: job.jobId });
        } else {
            self.postMessage({ type: 'error', jobId: job.jobId, message: error?.message || 'Conversion failed.' });
        }
    } finally {
        cancelledJobs.delete(job.jobId);
        activeJobId = null;
        if (pendingJob) runPendingJob();
    }
}

function isCancelled(jobId) {
    return cancelledJobs.has(jobId);
}

async function reportProgress(jobId, progress, stage) {
    if (isCancelled(jobId)) return false;
    self.postMessage({ type: 'progress', jobId, progress: Math.min(99, Math.max(0, progress)), stage });
    await new Promise(resolve => setTimeout(resolve, 0));
    return !isCancelled(jobId);
}

function grayscale(r, g, b) {
    return 0.299 * r + 0.587 * g + 0.114 * b;
}

async function convertImageToAscii(job) {
    const { width, height, settings, charRamp } = job;
    const data = new Uint8ClampedArray(job.pixels);
    const rampLength = charRamp.length;
    const whiteIndex = rampLength - 1;
    const hasToneChanges = settings.brightness !== 0 || settings.contrast !== 0 || settings.invertColors;

    if (hasToneChanges) {
        const factor = (259 * (settings.contrast + 255)) / (255 * (259 - settings.contrast));
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const i = (y * width + x) * 4;
                if (settings.brightness !== 0 || settings.contrast !== 0) {
                    data[i] = factor * (data[i] + settings.brightness - 128) + 128;
                    data[i + 1] = factor * (data[i + 1] + settings.brightness - 128) + 128;
                    data[i + 2] = factor * (data[i + 2] + settings.brightness - 128) + 128;
                }
                if (settings.invertColors) {
                    data[i] = 255 - data[i];
                    data[i + 1] = 255 - data[i + 1];
                    data[i + 2] = 255 - data[i + 2];
                }
            }
            if (y % CHUNK_ROWS === CHUNK_ROWS - 1 && !await reportProgress(job.jobId, 5 + 10 * y / height, 'Adjusting tones')) return null;
        }
    }

    let pixels = data;
    const edgeDetected = settings.edgeDetection === 'sobel' || settings.edgeDetection === 'dog';
    if (edgeDetected) {
        pixels = await applySobel(data, width, height, settings.edgeDetection === 'dog' ? settings.dogThreshold : settings.sobelThreshold, job.jobId);
        if (!pixels) return null;
    }

    let ascii;
    if (settings.enableDithering && !edgeDetected) {
        ascii = await applyDithering(pixels, width, height, settings.ditherAlgorithm, charRamp, settings.ignoreWhite, whiteIndex, job.jobId);
    } else {
        ascii = await mapPixels(pixels, width, height, charRamp, settings.ignoreWhite, whiteIndex, job.jobId, edgeDetected ? 76 : 18, edgeDetected ? 20 : 78);
    }
    if (ascii === null) return null;
    if (settings.trimLineSpaces) ascii = ascii.split('\n').map(line => line.replace(/[ \t]+$/, '')).join('\n');
    return ascii;
}

async function convolve(data, width, height, kernel, jobId, progressStart, progressSpan) {
    const output = new Float32Array(width * height);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            let sum = 0;
            for (let ky = 0; ky < 3; ky++) {
                for (let kx = 0; kx < 3; kx++) {
                    const pixelY = Math.min(height - 1, Math.max(0, y + ky - 1));
                    const pixelX = Math.min(width - 1, Math.max(0, x + kx - 1));
                    const srcIndex = (pixelY * width + pixelX) * 4;
                    sum += grayscale(data[srcIndex], data[srcIndex + 1], data[srcIndex + 2]) * kernel[ky][kx];
                }
            }
            output[y * width + x] = sum;
        }
        if (y % CHUNK_ROWS === CHUNK_ROWS - 1 && !await reportProgress(jobId, progressStart + progressSpan * y / height, 'Finding edges')) return null;
    }
    return output;
}

async function applySobel(data, width, height, threshold, jobId) {
    const gx = await convolve(data, width, height, sobelKernelX, jobId, 12, 18);
    if (!gx) return null;
    const gy = await convolve(data, width, height, sobelKernelY, jobId, 30, 18);
    if (!gy) return null;

    const count = width * height;
    const magnitudes = new Float32Array(count);
    let maxMagnitude = 0;
    for (let i = 0; i < count; i++) {
        const magnitude = Math.sqrt(gx[i] ** 2 + gy[i] ** 2);
        magnitudes[i] = magnitude;
        if (magnitude > maxMagnitude) maxMagnitude = magnitude;
        if (i % (width * CHUNK_ROWS) === 0 && !await reportProgress(jobId, 48 + 12 * i / count, 'Finding edges')) return null;
    }

    const normalizationFactor = maxMagnitude > 0 ? 255 / maxMagnitude : 0;
    const output = new Uint8ClampedArray(count * 4);
    for (let i = 0; i < count; i++) {
        const value = magnitudes[i] * normalizationFactor >= threshold ? 255 : 0;
        const index = i * 4;
        output[index] = value;
        output[index + 1] = value;
        output[index + 2] = value;
        output[index + 3] = 255;
    }
    return output;
}

function closestCharIndex(gray, rampLength) {
    const clamped = Math.max(0, Math.min(255, gray));
    const index = Math.floor((clamped / 256) * rampLength);
    return Math.max(0, Math.min(rampLength - 1, index));
}

function mapGrayToChar(gray, charRamp, ignoreWhite, whiteIndex) {
    const closestIndex = closestCharIndex(gray, charRamp.length);
    if (ignoreWhite && closestIndex === whiteIndex && gray >= 250) return ' ';
    return charRamp[closestIndex];
}

async function mapPixels(data, width, height, charRamp, ignoreWhite, whiteIndex, jobId, progressStart, progressSpan) {
    const rows = new Array(height);
    for (let y = 0; y < height; y++) {
        let row = '';
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            row += mapGrayToChar(data[i], charRamp, ignoreWhite, whiteIndex);
        }
        rows[y] = row;
        if (y % CHUNK_ROWS === CHUNK_ROWS - 1 && !await reportProgress(jobId, progressStart + progressSpan * y / height, 'Drawing characters')) return null;
    }
    return `${rows.join('\n')}\n`;
}

async function applyDithering(data, width, height, algorithm, charRamp, ignoreWhite, whiteIndex, jobId) {
    const grayValues = new Float64Array(width * height);
    const rampLength = charRamp.length;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            grayValues[y * width + x] = grayscale(data[i], data[i + 1], data[i + 2]);
        }
        if (y % CHUNK_ROWS === CHUNK_ROWS - 1 && !await reportProgress(jobId, 18 + 14 * y / height, 'Preparing dithering')) return null;
    }

    const addError = (x, y, error) => {
        if (x >= 0 && x < width && y >= 0 && y < height) {
            const index = y * width + x;
            grayValues[index] = Math.max(0, Math.min(255, grayValues[index] + error));
        }
    };
    const rows = new Array(height);
    for (let y = 0; y < height; y++) {
        let row = '';
        for (let x = 0; x < width; x++) {
            const oldGray = grayValues[y * width + x];
            if (algorithm === 'floyd' || algorithm === 'atkinson') {
                const closestIndex = closestCharIndex(oldGray, rampLength);
                const newGray = (closestIndex + 0.5) * (255 / rampLength);
                const error = oldGray - newGray;
                row += ignoreWhite && closestIndex === whiteIndex && oldGray >= 250 ? ' ' : charRamp[closestIndex];
                if (algorithm === 'floyd') {
                    addError(x + 1, y, error * 7 / 16);
                    addError(x - 1, y + 1, error * 3 / 16);
                    addError(x, y + 1, error * 5 / 16);
                    addError(x + 1, y + 1, error * 1 / 16);
                } else {
                    addError(x + 1, y, error * 1 / 8);
                    addError(x + 2, y, error * 1 / 8);
                    addError(x - 1, y + 1, error * 1 / 8);
                    addError(x, y + 1, error * 1 / 8);
                    addError(x + 1, y + 1, error * 1 / 8);
                    addError(x, y + 2, error * 1 / 8);
                }
            } else if (algorithm === 'noise') {
                row += mapGrayToChar(oldGray + (Math.random() - 0.5) * 30, charRamp, ignoreWhite, whiteIndex);
            } else if (algorithm === 'ordered') {
                const threshold = (bayerMatrix4x4[y % bayerSize][x % bayerSize] * bayerFactor - 0.5) * bayerThresholdScale;
                row += mapGrayToChar(oldGray + threshold, charRamp, ignoreWhite, whiteIndex);
            } else {
                row += mapGrayToChar(oldGray, charRamp, ignoreWhite, whiteIndex);
            }
        }
        rows[y] = row;
        if (y % CHUNK_ROWS === CHUNK_ROWS - 1 && !await reportProgress(jobId, 32 + 64 * y / height, 'Applying dithering')) return null;
    }
    return `${rows.join('\n')}\n`;
}
