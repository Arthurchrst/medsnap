document.addEventListener("DOMContentLoaded", () => {
    const pcView = document.getElementById('pc-view');
    const mobileView = document.getElementById('mobile-view');
    const video = document.getElementById('camera-stream');
    const captureBtn = document.getElementById('capture-btn');
    const canvas = document.getElementById('snapshot');
    const resultsDiv = document.getElementById('results');
    const ocrText = document.getElementById('ocr-text');

    // --- 1. DEVICE DETECTION & SETUP ---
    const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);

    if (isMobile) {
        mobileView.classList.remove('hidden');
        startCamera();
    } else {
        pcView.classList.remove('hidden');
        generateQRCode();
    }

    // --- 2. QR CODE GENERATOR (PC VIEW) ---
    function generateQRCode() {
        const currentUrl = window.location.href; 
        new QRCode(document.getElementById("qrcode"), {
            text: currentUrl,
            width: 200,
            height: 200,
        });
    }

    // --- 3. HARDWARE CAMERA ACCESS ---
    async function startCamera() {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ 
                video: { facingMode: "environment", focusMode: "continuous" } 
            });
            video.srcObject = stream;
        } catch (err) {
            console.error("Error accessing camera: ", err);
            alert("Could not access the camera. Please ensure permissions are granted.");
        }
    }

    // --- 4. CAPTURE, PREPROCESS, AND OCR ---
    captureBtn.addEventListener('click', () => {
        
        // 4A. Crop and Upscale (Targets the 80%x55% green box and scales 2x)
        const cropWidth = video.videoWidth * 0.8;
        const cropHeight = video.videoHeight * 0.55; 
        const startX = (video.videoWidth - cropWidth) / 2;
        const startY = (video.videoHeight - cropHeight) / 2;

        const scaleFactor = 2; 
        canvas.width = cropWidth * scaleFactor;
        canvas.height = cropHeight * scaleFactor;
        const context = canvas.getContext('2d');
        
        context.drawImage(
            video, 
            startX, startY, cropWidth, cropHeight, 
            0, 0, canvas.width, canvas.height      
        );

        // 4B. Gentle Grayscale & Contrast Preprocessing
        const imgData = context.getImageData(0, 0, canvas.width, canvas.height);
        const pixels = imgData.data;

        // Add a gentle contrast bump to make faded letters pop
        const contrast = 50; 
        const factor = (259 * (contrast + 255)) / (255 * (259 - contrast));

        for (let i = 0; i < pixels.length; i += 4) {
            const r = pixels[i];
            const g = pixels[i + 1];
            const b = pixels[i + 2];
            
            // 1. Grayscale
            const gray = 0.299 * r + 0.587 * g + 0.114 * b;
            
            // 2. Apply gentle contrast
            let newColor = factor * (gray - 128) + 128;
            if (newColor > 255) newColor = 255;
            if (newColor < 0) newColor = 0;
            
            pixels[i] = newColor;     
            pixels[i + 1] = newColor; 
            pixels[i + 2] = newColor; 
        }
        context.putImageData(imgData, 0, 0);

        // 4C. OCR Engine Execution
        resultsDiv.classList.remove('hidden');
        ocrText.innerHTML = "<strong>Analyzing image... please wait.</strong>";

        const imageData = canvas.toDataURL('image/png');
        
        Tesseract.recognize(
            imageData,
            'ind',
            { 
                logger: m => console.log(m),
                tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,- '
            }
        ).then(({ data: { text } }) => {
            if(text.trim() === "") {
                ocrText.innerHTML = "Could not find any clear text. Try snapping again in better lighting.";
                return;
            } 
            
            const formattedText = text.replace(/\n/g, "<br>");
            
            // 4D. Rule-Based Entity Extraction (Looking for mg/ml)
            const lines = text.split('\n'); 
            let extractedIngredients = [];
            const dosageRegex = /([a-zA-Z\s]+?)\s*\d+[\.,]?\d*\s*(mg|ml|m9|mq|g)/i; 

            lines.forEach(line => {
                const match = line.match(dosageRegex);
                if (match) {
                    let ingredient = match[1].trim();
                    ingredient = ingredient.replace(/[^a-zA-Z\s]/g, "").trim();
                    ingredient = ingredient.replace(/\s+[a-zA-Z]$/, "").trim();
                    ingredient = ingredient.replace(/\s{2,}/g, " ");
                    
                    if (ingredient.length > 3 && !extractedIngredients.includes(ingredient)) {
                        extractedIngredients.push(ingredient);
                    }
                }
            }); 

            const bestGuess = extractedIngredients.length > 0 ? extractedIngredients[0] : "";
            
            const ingredientsDisplay = extractedIngredients.length > 0 
                ? `<div style="padding: 10px; background: #e8f5e9; color: #2d6a4f; border-radius: 5px; margin-bottom: 10px;">
                    <strong>Detected Active Ingredients:</strong><br> ${extractedIngredients.join(', ')}
                   </div>` 
                : `<div style="padding: 10px; background: #ffebee; color: #c62828; border-radius: 5px; margin-bottom: 10px;">
                    <em>No exact dosages (mg/ml) detected. You may need to type the name manually.</em>
                   </div>`;

            // 4E. Render the Verification UI
            ocrText.innerHTML = `
                <div style="text-align: left; background: #fff; padding: 10px; border-radius: 8px; border: 1px solid #ddd; margin-bottom: 15px;">
                    <strong>Scanned Label Text (Cropped Area):</strong> <br> <span style="font-size: 0.9rem; color: #555;">${formattedText}</span>
                </div>
                
                ${ingredientsDisplay}

                <strong>Verify Medication Name:</strong><br>
                <input type="text" id="drug-input" value="${bestGuess}" style="padding: 12px; width: 100%; margin: 10px 0; font-size: 1.2rem; border: 2px solid #0056b3; border-radius: 5px; text-align: center;">
                <button id="search-db-btn" style="background-color: #28a745; color: white; padding: 15px 30px; font-size: 1.2rem; border: none; border-radius: 8px; cursor: pointer; width: 100%;">Search Database</button>
                
                <div id="api-results" style="margin-top: 20px;"></div>
            `;

            // 4F. Attach event listener to the dynamically created search button
            document.getElementById('search-db-btn').addEventListener('click', () => {
                const manualName = document.getElementById('drug-input').value;
                document.getElementById('api-results').innerHTML = "<strong>Searching...</strong>";
                fetchDrugInfo(manualName);
            });
        });
    });

    // --- 5. LOCAL JSON DATABASE FETCH ---
    async function fetchDrugInfo(drugName) {
        const apiResultsDiv = document.getElementById('api-results');
        
        try {
            // Fetch the local JSON file we just created
            const response = await fetch('drugs.json');
            const database = await response.json();

            // Convert the user's input to lowercase to match our JSON keys
            const searchKey = drugName.toLowerCase().trim();

            if (database[searchKey]) {
                const drug = database[searchKey];
                
                apiResultsDiv.innerHTML = `
                    <div style="text-align: left; background: #eef5fa; padding: 15px; border-radius: 8px;">
                        <h3 style="color: #0056b3; margin-top: 0;">Match Found: ${drug.name}</h3>
                        <p><strong>Kandungan:</strong> ${drug.ingredients}</p>
                        <p><strong>Indikasi:</strong> ${drug.purpose}</p>
                        <p><strong>Dosis:</strong> ${drug.dosage}</p>
                        <p style="color: #d9534f;"><strong>Peringatan:</strong> ${drug.warnings}</p>
                    </div>
                `;
            } else {
                apiResultsDiv.innerHTML = `<span style="color:red;">Obat "${drugName}" tidak ditemukan dalam database lokal.</span>`;
            }

        } catch (error) {
            console.error("Database Fetch Error:", error);
            apiResultsDiv.innerHTML = `<span style="color:red;">Gagal memuat database obat. Pastikan file drugs.json tersedia di folder Anda.</span>`;
        }
    }
});