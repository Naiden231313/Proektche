import os
import json
import time
import hashlib
from datetime import datetime
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
import redis
import requests
from dotenv import load_dotenv

load_dotenv()

app = FastAPI(title="Weather API with Redis Cache")

# Enable CORS for local testing if frontend is run standalone
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Redis Configuration
REDIS_HOST = os.getenv("REDIS_HOST", "localhost")
REDIS_PORT = int(os.getenv("REDIS_PORT", 6379))
redis_client = None

try:
    # Set socket_connect_timeout to avoid hanging indefinitely if Redis is down
    redis_client = redis.Redis(
        host=REDIS_HOST,
        port=REDIS_PORT,
        db=0,
        socket_connect_timeout=2,
        decode_responses=True
    )
except Exception as e:
    print(f"[-] Failed to initialize Redis connection: {e}")

# OpenWeatherMap Configuration
API_KEY = os.getenv("OPENWEATHER_API_KEY", "")

def generate_mock_weather(city: str):
    """
    Generates realistic, deterministic mock weather data based on the city name hash.
    This ensures that even without an OpenWeatherMap API key, the application works fully.
    """
    city_lower = city.strip().lower()
    # Simple hash of the city name to generate semi-random but consistent values
    h = int(hashlib.md5(city_lower.encode('utf-8')).hexdigest(), 16)
    
    # Deterministic values based on hash
    temp = round(10.0 + (h % 25) + ((h % 10) / 10.0), 1)  # 10.0 to 35.9 °C
    feels_like = round(temp + (-2.0 + (h % 5)), 1)
    humidity = 30 + (h % 60)                              # 30% to 89%
    wind_speed = round(1.0 + (h % 12) + ((h % 5) / 10.0), 1) # 1.0 to 13.4 m/s
    pressure = 990 + (h % 40)                             # 990 to 1029 hPa
    
    conditions = [
        {"desc": "ясно небе", "icon": "01d"},
        {"desc": "лека облачност", "icon": "02d"},
        {"desc": "разпръсната облачност", "icon": "03d"},
        {"desc": "значителна облачност", "icon": "04d"},
        {"desc": "слаб дъжд", "icon": "10d"},
        {"desc": "силен дъжд", "icon": "09d"},
        {"desc": "гръмотевична буря", "icon": "11d"},
        {"desc": "лек снеговалеж", "icon": "13d"},
        {"desc": "мъгла", "icon": "50d"}
    ]
    cond = conditions[h % len(conditions)]
    
    return {
        "city": city.strip().capitalize(),
        "temp": temp,
        "feels_like": feels_like,
        "humidity": humidity,
        "wind_speed": wind_speed,
        "pressure": pressure,
        "description": cond["desc"],
        "icon": cond["icon"],
        "is_mock": True,
        "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    }

@app.get("/api/health")
def health_check():
    """
    Checks backend health and connection to Redis database.
    """
    redis_ok = False
    redis_error = None
    if redis_client:
        try:
            redis_ok = redis_client.ping()
        except Exception as e:
            redis_error = str(e)
            
    return {
        "status": "healthy",
        "redis_connected": redis_ok,
        "redis_error": redis_error,
        "api_key_configured": bool(API_KEY)
    }

@app.get("/api/weather")
def get_weather(city: str = Query(..., min_length=1, description="Name of the city")):
    city_key = f"weather:{city.strip().lower()}"
    
    # 1. Try to fetch from Redis Cache
    if redis_client:
        try:
            cached_data = redis_client.get(city_key)
            if cached_data:
                data = json.loads(cached_data)
                data["cached"] = True
                data["cache_source"] = "Redis Cache"
                return data
        except Exception as e:
            print(f"[-] Error reading from Redis: {e}")
            # Continue execution to fetch live data if Redis fails

    # 2. Fetch live data (either OpenWeatherMap or Mock)
    data = None
    if API_KEY:
        try:
            # Query OpenWeatherMap API
            # lang=bg provides descriptions in Bulgarian
            url = f"http://api.openweathermap.org/data/2.5/weather"
            params = {
                "q": city,
                "appid": API_KEY,
                "units": "metric",
                "lang": "bg"
            }
            response = requests.get(url, params=params, timeout=5)
            
            if response.status_code == 200:
                raw_data = response.json()
                data = {
                    "city": raw_data["name"],
                    "temp": round(raw_data["main"]["temp"], 1),
                    "feels_like": round(raw_data["main"]["feels_like"], 1),
                    "humidity": raw_data["main"]["humidity"],
                    "wind_speed": round(raw_data["wind"]["speed"], 1),
                    "pressure": raw_data["main"]["pressure"],
                    "description": raw_data["weather"][0]["description"],
                    "icon": raw_data["weather"][0]["icon"],
                    "is_mock": False,
                    "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S")
                }
            elif response.status_code == 404:
                raise HTTPException(status_code=404, detail="Градът не е намерен")
            else:
                print(f"[-] API responded with code {response.status_code}. Falling back to mock data.")
        except requests.exceptions.RequestException as e:
            print(f"[-] Failed to connect to OpenWeather API: {e}. Falling back to mock.")
            
    # If no API key is provided, or API call failed, fall back to mock data
    if not data:
        data = generate_mock_weather(city)

    # 3. Save to Redis Cache (expires in 300 seconds / 5 minutes)
    if redis_client:
        try:
            redis_client.setex(
                city_key,
                300, # TTL in seconds
                json.dumps(data)
            )
        except Exception as e:
            print(f"[-] Error writing to Redis: {e}")

    # Set cached status for response
    data["cached"] = False
    data["cache_source"] = "Live API / Mock Generator"
    return data

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
