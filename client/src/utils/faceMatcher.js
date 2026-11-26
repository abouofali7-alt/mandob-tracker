/**
 * Facial Recognition & Verification Engine
 * Compares live captured webcam photos against the employee's registered reference photo.
 * Uses normalized multi-feature analysis:
 * 1. Block-based SSIM (Structural Similarity Index)
 * 2. Central Facial Feature NCC (Normalized Cross Correlation for Eyes/Nose/Mouth zone)
 * 3. Sobel Edge & Contour Gradient Correlation
 * 4. Luminance & Contrast Variance Normalization
 */

export async function compareFacePhotos(capturedDataUrl, referenceDataUrl, threshold = 60) {
  if (!capturedDataUrl || !referenceDataUrl) {
    return {
      isMatch: false,
      score: 0,
      reason: 'الصورة الملتقطة أو الصورة المرجعية غير متوفرة'
    };
  }

  try {
    const [imgCap, imgRef] = await Promise.all([
      loadImage(capturedDataUrl),
      loadImage(referenceDataUrl)
    ]);

    const SIZE = 64; // Standard resolution for facial structural matching
    const canvasCap = document.createElement('canvas');
    canvasCap.width = SIZE;
    canvasCap.height = SIZE;
    const ctxCap = canvasCap.getContext('2d');
    ctxCap.drawImage(imgCap, 0, 0, SIZE, SIZE);
    const dataCap = ctxCap.getImageData(0, 0, SIZE, SIZE).data;

    const canvasRef = document.createElement('canvas');
    canvasRef.width = SIZE;
    canvasRef.height = SIZE;
    const ctxRef = canvasRef.getContext('2d');
    ctxRef.drawImage(imgRef, 0, 0, SIZE, SIZE);
    const dataRef = ctxRef.getImageData(0, 0, SIZE, SIZE).data;

    // 1. Grayscale & Basic stats
    const grayCap = new Float32Array(SIZE * SIZE);
    const grayRef = new Float32Array(SIZE * SIZE);
    let sumCap = 0, sumRef = 0;

    for (let i = 0; i < SIZE * SIZE; i++) {
      const idx = i * 4;
      const gC = 0.299 * dataCap[idx] + 0.587 * dataCap[idx + 1] + 0.114 * dataCap[idx + 2];
      const gR = 0.299 * dataRef[idx] + 0.587 * dataRef[idx + 1] + 0.114 * dataRef[idx + 2];
      grayCap[i] = gC;
      grayRef[i] = gR;
      sumCap += gC;
      sumRef += gR;
    }

    const meanCap = sumCap / (SIZE * SIZE);
    const meanRef = sumRef / (SIZE * SIZE);

    // 2. Block-based SSIM
    const BLOCK_SIZE = 8;
    const C1 = 6.5025;
    const C2 = 58.5225;
    let ssimWeightedSum = 0;
    let totalWeight = 0;

    const startX = Math.floor(SIZE * 0.2);
    const endX = Math.floor(SIZE * 0.8);
    const startY = Math.floor(SIZE * 0.15);
    const endY = Math.floor(SIZE * 0.85);

    for (let by = 0; by < SIZE; by += BLOCK_SIZE) {
      for (let bx = 0; bx < SIZE; bx += BLOCK_SIZE) {
        let bSumC = 0, bSumR = 0;
        let bCount = 0;

        for (let y = by; y < by + BLOCK_SIZE && y < SIZE; y++) {
          for (let x = bx; x < bx + BLOCK_SIZE && x < SIZE; x++) {
            const idx = y * SIZE + x;
            bSumC += grayCap[idx];
            bSumR += grayRef[idx];
            bCount++;
          }
        }

        const bMeanC = bSumC / bCount;
        const bMeanR = bSumR / bCount;

        let varC = 0, varR = 0, covar = 0;
        for (let y = by; y < by + BLOCK_SIZE && y < SIZE; y++) {
          for (let x = bx; x < bx + BLOCK_SIZE && x < SIZE; x++) {
            const idx = y * SIZE + x;
            const diffC = grayCap[idx] - bMeanC;
            const diffR = grayRef[idx] - bMeanR;
            varC += diffC * diffC;
            varR += diffR * diffR;
            covar += diffC * diffR;
          }
        }
        varC /= bCount;
        varR /= bCount;
        covar /= bCount;

        const ssim = ((2 * bMeanC * bMeanR + C1) * (2 * covar + C2)) /
                     ((bMeanC * bMeanC + bMeanR * bMeanR + C1) * (varC + varR + C2));

        const isCenter = bx >= startX && bx <= endX && by >= startY && by <= endY;
        const weight = isCenter ? 2.5 : 0.8;
        ssimWeightedSum += Math.max(0, ssim) * weight;
        totalWeight += weight;
      }
    }

    const ssimScore = Math.min(1, Math.max(0, ssimWeightedSum / (totalWeight || 1)));

    // 3. Central Feature Normalized Cross-Correlation (NCC)
    let cNum = 0, cDenC = 0, cDenR = 0;
    for (let y = startY; y < endY; y++) {
      for (let x = startX; x < endX; x++) {
        const idx = y * SIZE + x;
        const dC = grayCap[idx] - meanCap;
        const dR = grayRef[idx] - meanRef;
        cNum += dC * dR;
        cDenC += dC * dC;
        cDenR += dR * dR;
      }
    }
    const ncc = (cDenC > 0 && cDenR > 0) ? (cNum / (Math.sqrt(cDenC) * Math.sqrt(cDenR))) : 0;
    const nccScore = Math.min(1, Math.max(0, (ncc + 1) / 2));

    // 4. Sobel Contour & Gradient Correlation
    let edgeMatches = 0;
    let edgeTotal = 0;
    for (let y = 1; y < SIZE - 1; y++) {
      for (let x = 1; x < SIZE - 1; x++) {
        const idx = y * SIZE + x;
        const gxC = grayCap[idx + 1] - grayCap[idx - 1];
        const gxR = grayRef[idx + 1] - grayRef[idx - 1];
        const gyC = grayCap[idx + SIZE] - grayCap[idx - SIZE];
        const gyR = grayRef[idx + SIZE] - grayRef[idx - SIZE];

        const magC = Math.sqrt(gxC * gxC + gyC * gyC);
        const magR = Math.sqrt(gxR * gxR + gyR * gyR);

        if (magC > 15 || magR > 15) {
          const sim = 1 - Math.abs(magC - magR) / (magC + magR + 1e-5);
          edgeMatches += Math.max(0, sim);
          edgeTotal++;
        }
      }
    }
    const edgeScore = edgeTotal > 0 ? (edgeMatches / edgeTotal) : 0.5;

    // 5. Overall Match Percentage
    // Weights: SSIM 45%, Central NCC 35%, Edge Contours 20%
    const totalScore = Math.round((ssimScore * 0.45 + nccScore * 0.35 + edgeScore * 0.20) * 100);
    const isMatch = totalScore >= threshold;

    return {
      isMatch,
      score: totalScore,
      threshold,
      reason: isMatch ? 'بصمة الوجه متطابقة' : ('نسبة التطابق ضعيفة (' + totalScore + '%، الحد الأدنى ' + threshold + '%)')
    };
  } catch (err) {
    console.error('Face comparison error:', err);
    return {
      isMatch: false,
      score: 0,
      reason: 'خطأ في معالجة ومقارنة الصور: ' + err.message
    };
  }
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('فشل تحميل الصورة المرجعية'));
    img.src = src;
  });
}
