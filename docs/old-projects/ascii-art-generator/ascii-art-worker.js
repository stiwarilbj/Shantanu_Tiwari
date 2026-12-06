// Public message contract: ascii-conversion/v1, executed by ascii-ramp-v4.
const CONVERSION_API_VERSION = 1;
const ALGORITHM_VERSION = 'ascii-ramp-v4';
const CHUNK_ROWS = 12;
const MAX_OUTPUT_CHARACTERS = 1_000_000;
const cancelledJobs = new Set();
const gaussianKernelCache = new Map();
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
            self.postMessage(responseEnvelope('cancelled', message.jobId));
        }
        return;
    }

    if (message.type !== 'process') return;
    if (pendingJob) self.postMessage(responseEnvelope('cancelled', pendingJob.jobId));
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
        const request = validateConversionRequest(job);
        const ascii = await convertImageToAscii(request);
        if (cancelledJobs.has(job.jobId)) {
            self.postMessage(responseEnvelope('cancelled', job.jobId));
        } else {
            self.postMessage({
                ...responseEnvelope('complete', job.jobId),
                ascii,
                output: {
                    width: request.normalizedImage.width,
                    height: request.normalizedImage.height,
                    characters: request.normalizedImage.width * request.normalizedImage.height
                },
                settings: request.settings,
                validationWarnings: request.validationWarnings
            });
        }
    } catch (error) {
        if (cancelledJobs.has(job.jobId)) {
            self.postMessage(responseEnvelope('cancelled', job.jobId));
        } else {
            self.postMessage({ ...responseEnvelope('error', job.jobId), message: error?.message || 'Conversion failed.' });
        }
    } finally {
        cancelledJobs.delete(job.jobId);
        activeJobId = null;
        if (pendingJob) runPendingJob();
    }
}

function responseEnvelope(type, jobId) {
    return { type, jobId, apiVersion: CONVERSION_API_VERSION, algorithmVersion: ALGORITHM_VERSION };
}

function clampSetting(value, min, max, fallback, name, warnings) {
    const numeric = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(numeric)) {
        warnings.push(`${name} was invalid and used its default`);
        return fallback;
    }
    const clamped = Math.min(max, Math.max(min, numeric));
    if (clamped !== numeric) warnings.push(`${name} was clamped to its supported range`);
    return clamped;
}

function booleanSetting(value, fallback, name, warnings) {
    if (typeof value === 'boolean') return value;
    warnings.push(`${name} was invalid and used its default`);
    return fallback;
}

function enumSetting(value, allowed, fallback, name, warnings) {
    if (allowed.includes(value)) return value;
    warnings.push(`${name} was unsupported and used its default`);
    return fallback;
}

function validateConversionRequest(message) {
    if (!Number.isSafeInteger(message.jobId) || message.jobId < 1) {
        throw new Error('The conversion job ID is invalid.');
    }
    if (message.apiVersion !== CONVERSION_API_VERSION) {
        throw new Error(`Unsupported conversion API version: ${message.apiVersion ?? 'missing'}`);
    }
    if (message.algorithmVersion !== ALGORITHM_VERSION) {
        throw new Error(`Unsupported conversion algorithm: ${message.algorithmVersion ?? 'missing'}`);
    }

    const image = message.normalizedImage;
    if (!image || image.format !== 'rgba8' || !(image.pixels instanceof ArrayBuffer)) {
        throw new Error('The normalized image must use the rgba8 pixel format.');
    }
    const width = Number(image.width);
    const height = Number(image.height);
    if (!Number.isInteger(width) || width < 1 || width > 500 || !Number.isInteger(height) || height < 1) {
        throw new Error('The normalized image dimensions are invalid.');
    }
    if (width * height > MAX_OUTPUT_CHARACTERS || image.pixels.byteLength !== width * height * 4) {
        throw new Error('The normalized image buffer does not match its dimensions or exceeds the output limit.');
    }

    const rawSettings = message.settings || {};
    const warnings = [];
    const outputWidth = Math.round(clampSetting(rawSettings.outputWidth, 10, 500, width, 'Output width', warnings));
    const maxHeight = Math.max(1, Math.floor(MAX_OUTPUT_CHARACTERS / outputWidth));
    const outputHeight = Math.round(clampSetting(rawSettings.outputHeight, 1, maxHeight, height, 'Output height', warnings));
    if (outputWidth !== width || outputHeight !== height) {
        throw new Error('The output size must match the normalized image. Prepare the image at the clamped dimensions and retry.');
    }

    const ramp = rawSettings.characterRamp;
    if (!Array.isArray(ramp) || ramp.length < 2 || ramp.length > 1000 || ramp.some(character => typeof character !== 'string' || Array.from(character).length !== 1 || /[\r\n\0]/u.test(character))) {
        throw new Error('The character ramp must contain 2 to 1,000 single-line characters.');
    }
    const rawDensities = rawSettings.characterDensities;
    let characterDensities = null;
    if (rawDensities !== null && rawDensities !== undefined) {
        if (!Array.isArray(rawDensities) || rawDensities.length !== ramp.length || rawDensities.some(value => typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1)) {
            throw new Error('Character densities must contain one measured coverage value from 0 to 1 for every ramp character.');
        }
        const ascending = rawDensities[rawDensities.length - 1] >= rawDensities[0];
        for (let i = 1; i < rawDensities.length; i++) {
            if (ascending ? rawDensities[i] < rawDensities[i - 1] : rawDensities[i] > rawDensities[i - 1]) {
                throw new Error('Character densities must be sorted in the same order as the ramp.');
            }
        }
        characterDensities = rawDensities;
    }

    const dithering = rawSettings.dithering || {};
    const edge = rawSettings.edge || {};
    const preprocessing = rawSettings.preprocessing || {};
    const noiseSeed = Math.floor(clampSetting(rawSettings.noiseSeed, 0, 0xffffffff, 0, 'Noise seed', warnings)) >>> 0;
    const settings = {
        outputWidth,
        outputHeight,
        brightness: Math.round(clampSetting(rawSettings.brightness, -100, 100, 0, 'Brightness', warnings)),
        contrast: Math.round(clampSetting(rawSettings.contrast, -100, 100, 0, 'Contrast', warnings)),
        invertColors: booleanSetting(rawSettings.invertColors, false, 'Invert tones', warnings),
        ignoreWhite: booleanSetting(rawSettings.ignoreWhite, true, 'Keep white areas blank', warnings),
        characterRamp: ramp,
        characterDensities,
        dithering: {
            enabled: booleanSetting(dithering.enabled, false, 'Dithering', warnings),
            algorithm: enumSetting(dithering.algorithm, ['floyd', 'atkinson', 'noise', 'ordered'], 'floyd', 'Dithering method', warnings)
        },
        edge: {
            algorithm: enumSetting(edge.algorithm, ['none', 'sobel', 'dog'], 'none', 'Edge treatment', warnings),
            threshold: Math.round(clampSetting(edge.threshold, 0, 255, 50, 'Edge threshold', warnings))
        },
        trimLineSpaces: booleanSetting(rawSettings.trimLineSpaces, false, 'Trim trailing spaces', warnings),
        noiseSeed,
        preprocessing: {
            blur: clampSetting(preprocessing.blur, 0, 3, 0, 'Blur', warnings),
            mirrorHorizontal: booleanSetting(preprocessing.mirrorHorizontal, false, 'Horizontal mirror', warnings),
            flipVertical: booleanSetting(preprocessing.flipVertical, false, 'Vertical flip', warnings),
            characterProportions: clampSetting(preprocessing.characterProportions, 0.3, 1, 0.6, 'Output proportions', warnings)
        }
    };

    return {
        jobId: message.jobId,
        apiVersion: CONVERSION_API_VERSION,
        algorithmVersion: ALGORITHM_VERSION,
        normalizedImage: { format: 'rgba8', width, height, pixels: image.pixels },
        settings,
        validationWarnings: warnings
    };
}

function isCancelled(jobId) {
    return cancelledJobs.has(jobId);
}

async function reportProgress(jobId, progress, stage) {
    if (isCancelled(jobId)) return false;
    self.postMessage({ ...responseEnvelope('progress', jobId), progress: Math.min(99, Math.max(0, progress)), stage });
    await new Promise(resolve => setTimeout(resolve, 0));
    return !isCancelled(jobId);
}

function grayscale(r, g, b) {
    return 0.299 * r + 0.587 * g + 0.114 * b;
}

async function convertImageToAscii(job) {
    const { width, height, pixels } = job.normalizedImage;
    const { settings } = job;
    const charRamp = settings.characterRamp;
    const data = new Uint8ClampedArray(pixels);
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

    let outputPixels = data;
    const edgeDetected = settings.edge.algorithm === 'sobel' || settings.edge.algorithm === 'dog';
    if (settings.edge.algorithm === 'sobel') {
        outputPixels = await applySobel(data, width, height, settings.edge.threshold, job.jobId);
        if (!outputPixels) return null;
    } else if (settings.edge.algorithm === 'dog') {
        outputPixels = await applyDifferenceOfGaussians(data, width, height, settings.edge.threshold, job.jobId);
        if (!outputPixels) return null;
    }

    let ascii;
    if (settings.dithering.enabled && !edgeDetected) {
        ascii = await applyDithering(outputPixels, width, height, settings.dithering.algorithm, charRamp, settings.characterDensities, settings.ignoreWhite, whiteIndex, job.jobId, settings.noiseSeed);
    } else {
        ascii = await mapPixels(outputPixels, width, height, charRamp, settings.characterDensities, settings.ignoreWhite, whiteIndex, job.jobId, edgeDetected ? 76 : 18, edgeDetected ? 20 : 78);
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

function getGaussianKernel(sigma) {
    if (gaussianKernelCache.has(sigma)) return gaussianKernelCache.get(sigma);
    const radius = Math.ceil(sigma * 3);
    const kernel = new Float32Array(radius * 2 + 1);
    let total = 0;
    for (let offset = -radius; offset <= radius; offset++) {
        const weight = Math.exp(-(offset * offset) / (2 * sigma * sigma));
        kernel[offset + radius] = weight;
        total += weight;
    }
    for (let i = 0; i < kernel.length; i++) kernel[i] /= total;
    gaussianKernelCache.set(sigma, kernel);
    return kernel;
}

async function blurGrayscale(grayValues, width, height, sigma, jobId, progressStart, progressSpan) {
    const kernel = getGaussianKernel(sigma);
    const radius = (kernel.length - 1) / 2;
    const horizontal = new Float32Array(width * height);
    const blurred = new Float32Array(width * height);

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            let value = 0;
            for (let k = -radius; k <= radius; k++) {
                const sampleX = Math.min(width - 1, Math.max(0, x + k));
                value += grayValues[y * width + sampleX] * kernel[k + radius];
            }
            horizontal[y * width + x] = value;
        }
        if (y % CHUNK_ROWS === CHUNK_ROWS - 1 && !await reportProgress(jobId, progressStart + progressSpan * 0.5 * y / height, 'Blurring image')) return null;
    }

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            let value = 0;
            for (let k = -radius; k <= radius; k++) {
                const sampleY = Math.min(height - 1, Math.max(0, y + k));
                value += horizontal[sampleY * width + x] * kernel[k + radius];
            }
            blurred[y * width + x] = value;
        }
        if (y % CHUNK_ROWS === CHUNK_ROWS - 1 && !await reportProgress(jobId, progressStart + progressSpan * (0.5 + 0.5 * y / height), 'Blurring image')) return null;
    }
    return blurred;
}

async function applyDifferenceOfGaussians(data, width, height, threshold, jobId) {
    const grayValues = new Float32Array(width * height);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const pixelIndex = (y * width + x) * 4;
            grayValues[y * width + x] = grayscale(data[pixelIndex], data[pixelIndex + 1], data[pixelIndex + 2]);
        }
        if (y % CHUNK_ROWS === CHUNK_ROWS - 1 && !await reportProgress(jobId, 12 + 3 * y / height, 'Preparing DoG filter')) return null;
    }

    const fineBlur = await blurGrayscale(grayValues, width, height, 1, jobId, 15, 17);
    if (!fineBlur) return null;
    const broadBlur = await blurGrayscale(grayValues, width, height, 2, jobId, 32, 17);
    if (!broadBlur) return null;

    const output = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const index = y * width + x;
            const edge = Math.abs(fineBlur[index] - broadBlur[index]) >= threshold ? 255 : 0;
            const pixelIndex = index * 4;
            output[pixelIndex] = edge;
            output[pixelIndex + 1] = edge;
            output[pixelIndex + 2] = edge;
            output[pixelIndex + 3] = 255;
        }
        if (y % CHUNK_ROWS === CHUNK_ROWS - 1 && !await reportProgress(jobId, 49 + 24 * y / height, 'Thresholding DoG edges')) return null;
    }
    return output;
}

function hasUsableCharacterDensities(characterDensities, rampLength) {
    return Array.isArray(characterDensities)
        && characterDensities.length === rampLength
        && Math.abs(characterDensities[rampLength - 1] - characterDensities[0]) > 1e-8;
}

function closestCharIndex(gray, rampLength, characterDensities = null) {
    const clamped = Math.max(0, Math.min(255, gray));
    if (hasUsableCharacterDensities(characterDensities, rampLength)) {
        const firstDensity = characterDensities[0];
        const lastDensity = characterDensities[rampLength - 1];
        const targetDensity = firstDensity + (clamped / 255) * (lastDensity - firstDensity);
        const ascending = lastDensity >= firstDensity;
        let low = 0;
        let high = rampLength - 1;
        while (low <= high) {
            const middle = (low + high) >> 1;
            const density = characterDensities[middle];
            if (ascending ? density < targetDensity : density > targetDensity) low = middle + 1;
            else high = middle - 1;
        }
        const right = Math.min(rampLength - 1, low);
        const left = Math.max(0, low - 1);
        return Math.abs(characterDensities[left] - targetDensity) <= Math.abs(characterDensities[right] - targetDensity) ? left : right;
    }
    const index = Math.floor((clamped / 256) * rampLength);
    return Math.max(0, Math.min(rampLength - 1, index));
}

function grayValueForCharIndex(index, rampLength, characterDensities = null) {
    if (hasUsableCharacterDensities(characterDensities, rampLength)) {
        const span = characterDensities[rampLength - 1] - characterDensities[0];
        return 255 * ((characterDensities[index] - characterDensities[0]) / span);
    }
    return (index + 0.5) * (255 / rampLength);
}

function mapGrayToChar(gray, charRamp, characterDensities, ignoreWhite, whiteIndex) {
    const closestIndex = closestCharIndex(gray, charRamp.length, characterDensities);
    if (ignoreWhite && closestIndex === whiteIndex && gray >= 250) return ' ';
    return charRamp[closestIndex];
}

async function mapPixels(data, width, height, charRamp, characterDensities, ignoreWhite, whiteIndex, jobId, progressStart, progressSpan) {
    const rows = new Array(height);
    for (let y = 0; y < height; y++) {
        let row = '';
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            row += mapGrayToChar(data[i], charRamp, characterDensities, ignoreWhite, whiteIndex);
        }
        rows[y] = row;
        if (y % CHUNK_ROWS === CHUNK_ROWS - 1 && !await reportProgress(jobId, progressStart + progressSpan * y / height, 'Drawing characters')) return null;
    }
    return `${rows.join('\n')}\n`;
}

function createSeededRandom(seed) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6D2B79F5) >>> 0;
        let value = state;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}

async function applyDithering(data, width, height, algorithm, charRamp, characterDensities, ignoreWhite, whiteIndex, jobId, noiseSeed) {
    const rampLength = charRamp.length;
    const random = createSeededRandom(noiseSeed);
    const isErrorDiffusion = algorithm === 'floyd' || algorithm === 'atkinson';
    const addRowError = (row, x, error) => {
        if (row && x >= 0 && x < width) row[x] = Math.max(0, Math.min(255, row[x] + error));
    };
    const rows = new Array(height);

    if (isErrorDiffusion) {
        let currentRow = new Float32Array(width);
        let nextRow = new Float32Array(width);
        let twoRowsAhead = algorithm === 'atkinson' ? new Float32Array(width) : null;
        const loadGrayRow = (row, y) => {
            if (!row) return;
            if (y >= height) {
                row.fill(0);
                return;
            }
            const rowOffset = y * width * 4;
            for (let x = 0; x < width; x++) {
                const pixelIndex = rowOffset + x * 4;
                row[x] = grayscale(data[pixelIndex], data[pixelIndex + 1], data[pixelIndex + 2]);
            }
        };
        loadGrayRow(currentRow, 0);
        loadGrayRow(nextRow, 1);
        loadGrayRow(twoRowsAhead, 2);

        for (let y = 0; y < height; y++) {
            const direction = y % 2 === 0 ? 1 : -1;
            const rowCharacters = new Array(width);
            for (let step = 0; step < width; step++) {
                const x = direction === 1 ? step : width - step - 1;
                const oldGray = currentRow[x];
                const closestIndex = closestCharIndex(oldGray, rampLength, characterDensities);
                const newGray = grayValueForCharIndex(closestIndex, rampLength, characterDensities);
                const error = oldGray - newGray;
                rowCharacters[x] = ignoreWhite && closestIndex === whiteIndex && oldGray >= 250 ? ' ' : charRamp[closestIndex];

                if (algorithm === 'floyd') {
                    addRowError(currentRow, x + direction, error * 7 / 16);
                    addRowError(nextRow, x - direction, error * 3 / 16);
                    addRowError(nextRow, x, error * 5 / 16);
                    addRowError(nextRow, x + direction, error * 1 / 16);
                } else {
                    addRowError(currentRow, x + direction, error * 1 / 8);
                    addRowError(currentRow, x + direction * 2, error * 1 / 8);
                    addRowError(nextRow, x - direction, error * 1 / 8);
                    addRowError(nextRow, x, error * 1 / 8);
                    addRowError(nextRow, x + direction, error * 1 / 8);
                    addRowError(twoRowsAhead, x, error * 1 / 8);
                }
            }
            rows[y] = rowCharacters.join('');

            const recycledRow = currentRow;
            currentRow = nextRow;
            if (algorithm === 'atkinson') {
                nextRow = twoRowsAhead;
                twoRowsAhead = recycledRow;
                loadGrayRow(twoRowsAhead, y + 3);
            } else {
                nextRow = recycledRow;
                loadGrayRow(nextRow, y + 2);
            }
            if (y % CHUNK_ROWS === CHUNK_ROWS - 1 && !await reportProgress(jobId, 18 + 78 * y / height, 'Applying dithering')) return null;
        }
        return `${rows.join('\n')}\n`;
    }

    for (let y = 0; y < height; y++) {
        let row = '';
        for (let x = 0; x < width; x++) {
            const pixelIndex = (y * width + x) * 4;
            const gray = grayscale(data[pixelIndex], data[pixelIndex + 1], data[pixelIndex + 2]);
            if (algorithm === 'noise') {
                row += mapGrayToChar(gray + (random() - 0.5) * 30, charRamp, characterDensities, ignoreWhite, whiteIndex);
            } else if (algorithm === 'ordered') {
                const threshold = (bayerMatrix4x4[y % bayerSize][x % bayerSize] * bayerFactor - 0.5) * bayerThresholdScale;
                row += mapGrayToChar(gray + threshold, charRamp, characterDensities, ignoreWhite, whiteIndex);
            } else {
                row += mapGrayToChar(gray, charRamp, characterDensities, ignoreWhite, whiteIndex);
            }
        }
        rows[y] = row;
        if (y % CHUNK_ROWS === CHUNK_ROWS - 1 && !await reportProgress(jobId, 18 + 78 * y / height, 'Applying dithering')) return null;
    }
    return `${rows.join('\n')}\n`;
}
