document.addEventListener("DOMContentLoaded", () => {
    // DOM Elements
    const searchForm = document.getElementById("search-form");
    const cityInput = document.getElementById("city-input");
    const cityChips = document.querySelectorAll(".city-chip");
    const healthDot = document.querySelector(".health-dot");
    const healthText = document.getElementById("health-text");
    
    const welcomeView = document.getElementById("welcome-view");
    const loader = document.getElementById("loader");
    const weatherView = document.getElementById("weather-view");
    
    // Weather View Elements
    const cityName = document.getElementById("city-name");
    const fetchTime = document.getElementById("fetch-time");
    const weatherIcon = document.getElementById("weather-icon");
    const tempValue = document.getElementById("temp-value");
    const weatherDesc = document.getElementById("weather-desc");
    const feelsLikeVal = document.getElementById("feels-like-val");
    const humidityVal = document.getElementById("humidity-val");
    const windVal = document.getElementById("wind-val");
    const pressureVal = document.getElementById("pressure-val");
    
    // Telemetry Elements
    const cacheBadge = document.getElementById("cache-badge");
    const cacheBadgeText = document.getElementById("cache-badge-text");
    const cacheLatencyBadge = document.getElementById("cache-latency-badge");
    const telemetrySource = document.getElementById("telemetry-source");
    const telemetryMode = document.getElementById("telemetry-mode");
    const telemetryServerTime = document.getElementById("telemetry-server-time");
    const telemetryRedisStatus = document.getElementById("telemetry-redis-status");

    // Check Backend API Health
    async function checkHealth() {
        try {
            const start = performance.now();
            const response = await fetch("/api/health");
            const duration = (performance.now() - start).toFixed(1);
            
            if (response.ok) {
                const data = await response.json();
                if (data.redis_connected) {
                    healthDot.className = "health-dot status-online";
                    healthText.textContent = `Свързан с API и Redis (${duration} ms)`;
                } else {
                    healthDot.className = "health-dot status-warning";
                    healthText.textContent = "API работи, но Redis е офлайн!";
                }
            } else {
                throw new Error("API грешка");
            }
        } catch (error) {
            healthDot.className = "health-dot status-offline";
            healthText.textContent = "Неуспешна връзка с API сървъра!";
            console.error("Health check error:", error);
        }
    }

    // Initial check and set interval every 10 seconds
    checkHealth();
    setInterval(checkHealth, 10000);

    // Form Submit Handler
    searchForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const city = cityInput.value.trim();
        if (city) {
            getWeatherData(city);
        }
    });

    // Quick City Chips Event Listeners
    cityChips.forEach(chip => {
        chip.addEventListener("click", () => {
            const city = chip.dataset.city;
            cityInput.value = city;
            getWeatherData(city);
        });
    });

    // Fetch Weather Data
    async function getWeatherData(city) {
        // Show loader and hide views
        welcomeView.classList.add("hidden");
        weatherView.classList.add("hidden");
        // Remove existing error views if any
        const existingError = document.querySelector(".error-view");
        if (existingError) {
            existingError.remove();
        }
        loader.classList.remove("hidden");

        const startTime = performance.now();

        try {
            // Fetch from backend proxied by Nginx
            const response = await fetch(`/api/weather?city=${encodeURIComponent(city)}`);
            const endTime = performance.now();
            const clientLatency = (endTime - startTime).toFixed(1);

            if (!response.ok) {
                const errorData = await response.json();
                throw new Error(errorData.detail || "Възникна грешка при зареждане на данните.");
            }

            const data = await response.json();

            // Populate UI Elements
            cityName.textContent = data.city;
            
            // Format current time
            const now = new Date();
            fetchTime.innerHTML = `<i class="fa-regular fa-clock"></i> Време на опресняване: ${now.toLocaleTimeString()}`;
            
            // Set Weather Icon
            weatherIcon.src = `https://openweathermap.org/img/wn/${data.icon}@4x.png`;
            weatherIcon.alt = data.description;
            
            // Set Temperatures
            tempValue.textContent = Math.round(data.temp);
            feelsLikeVal.textContent = `${data.feels_like}°C`;
            
            // Set Weather Details
            humidityVal.textContent = `${data.humidity}%`;
            windVal.textContent = `${data.wind_speed} m/s`;
            pressureVal.textContent = `${data.pressure} hPa`;
            weatherDesc.textContent = data.description;

            // Cache Telemetry Details
            if (data.cached) {
                // Cache HIT (Redis)
                cacheBadge.className = "cache-badge badge-hit";
                cacheBadgeText.textContent = "CACHED (REDIS)";
                telemetryRedisStatus.textContent = "Прочетен (Redis Hit)";
                telemetryRedisStatus.style.color = "#2ec4b6";
            } else {
                // Cache MISS (Live API)
                cacheBadge.className = "cache-badge badge-miss";
                cacheBadgeText.textContent = "LIVE (API)";
                telemetryRedisStatus.textContent = "Записан (Redis Miss, TTL: 300s)";
                telemetryRedisStatus.style.color = "#4cc9f0";
            }

            telemetrySource.textContent = data.cache_source;
            telemetryMode.textContent = data.is_mock ? "Генератор (Демо данни)" : "Реален (API)";
            
            // Show request latency
            telemetryServerTime.textContent = `${clientLatency} ms`;
            cacheLatencyBadge.textContent = `${clientLatency} ms`;
            if (clientLatency < 35) {
                cacheLatencyBadge.className = "latency-badge text-fast";
            } else {
                cacheLatencyBadge.className = "latency-badge text-slow";
            }

            // Show results
            loader.classList.add("hidden");
            weatherView.classList.remove("hidden");

        } catch (error) {
            loader.classList.add("hidden");
            displayError(error.message);
        }
    }

    // Display beautiful error view
    function displayError(message) {
        // Create error structure
        const errorView = document.createElement("div");
        errorView.className = "error-view glass card-fade-in";
        errorView.innerHTML = `
            <i class="fa-solid fa-triangle-exclamation error-icon"></i>
            <h3>Грешка при извличане</h3>
            <p>${message}</p>
            <button class="city-chip" onclick="this.parentElement.remove(); document.getElementById('welcome-view').classList.remove('hidden');" style="margin-top: 10px;">Назад</button>
        `;
        
        // Append error to results panel
        const resultsPanel = document.querySelector(".results-panel");
        resultsPanel.appendChild(errorView);
    }
});
