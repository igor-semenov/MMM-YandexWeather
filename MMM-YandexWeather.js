/* global Module */

/**
 * MagicMirror² Module: MMM-YandexWeather
 *
 * A MagicMirror² module for displaying weather information from Yandex Weather API v3.
 *
 * By isemenov
 * MIT Licensed.
 */
Module.register('MMM-YandexWeather', {
  /**
   * Default module configuration
   */
  defaults: {
    // Yandex Weather API key (required)
    apiKey: '',

    // Location coordinates
    lat: 55.75396, // Moscow latitude
    lon: 37.620393, // Moscow longitude

    // Update interval in milliseconds (default: 60 minutes = 24 requests/day for free tier)
    updateInterval: 60 * 60 * 1000,

    // Animation speed for DOM updates
    animationSpeed: 1000,

    // Language for labels
    lang: 'ru',

    // Show forecast section
    showForecast: true,

    // Maximum number of days to show in forecast
    maxNumberOfDays: 7,

    // Show hourly forecast
    showHourlyForecast: false,

    // Maximum number of hours to show
    maxHourlyForecastEntries: 12,

    // Show the next sunrise/sunset event (top-right, under the "Updated" stamp)
    showSunriseSunset: true,

    // Show "feels like" temperature
    showFeelsLike: true,

    // Show humidity
    showHumidity: true,

    // Show wind information
    showWind: true,

    // Fade forecast items
    fade: true,

    // Fade point (0-1, where to start fading)
    fadePoint: 0.25,

    // Round temperature values
    roundTemp: true,

    // Show description
    showDescription: true,

    // Colored icons
    colored: false,

    // Table class (options: xsmall, small, medium, large, xlarge)
    tableClass: 'small',

    // Maximum width of the widget (e.g. "250px", "20em", null = no limit)
    maxWidth: null
  },

  /**
   * Required MagicMirror² version
   */
  requiresVersion: '2.1.0',

  /**
   * Module start sequence
   */
  start() {
    Log.info(`Starting module: ${this.name}`)

    // Validate API key
    if (!this.config.apiKey) {
      Log.error('YandexWeather: API key is not configured!')
      this.updateAvailable = false
      return
    }

    // Initialize variables
    this.weatherData = null
    this.forecastData = null
    this.hourlyData = null
    this.loaded = false
    this.error = null
    this.lastUpdated = null

    // Schedule first update
    this.scheduleUpdate(this.config.initialLoadDelay || 0)
  },

  /**
   * Override getScripts method
   */
  getScripts() {
    return ['moment.js']
  },

  /**
   * Override getStyles method
   */
  getStyles() {
    return ['font-awesome.css', 'weather-icons.css', 'yandexweather.css']
  },

  /**
   * Override getTranslations method
   */
  getTranslations() {
    return {
      en: 'translations/en.json',
      ru: 'translations/ru.json'
    }
  },

  /**
   * Schedule next update
   *
   * @param {number} delay - Delay in milliseconds
   */
  scheduleUpdate(delay) {
    let nextLoad = this.config.updateInterval
    if (typeof delay !== 'undefined' && delay >= 0) {
      nextLoad = delay
    }

    setTimeout(() => {
      this.updateWeather()
    }, nextLoad)
  },

  /**
   * Update weather data
   */
  updateWeather() {
    if (!this.config.apiKey) {
      Log.error('YandexWeather: Cannot update - API key missing')
      return
    }

    this.fetchWeather()
    // Next update is scheduled in socketNotificationReceived once the
    // cache/fresh decision is known, so the remaining interval is correct.
  },

  /**
   * Fetch all weather data in a single GraphQL request
   */
  fetchWeather() {
    this.sendSocketNotification('FETCH_YANDEX_WEATHER', {
      apiKey: this.config.apiKey,
      query: this.getWeatherQuery(),
      updateInterval: this.config.updateInterval,
      lat: this.config.lat,
      lon: this.config.lon,
    })
  },

  /**
   * Build a single GraphQL query for all weather data
   */
  getWeatherQuery() {
    return `{
      weatherByPoint(request: { lat: ${this.config.lat}, lon: ${this.config.lon} }) {
        now {
          temperature
          feelsLike
          windSpeed
          windDirection
          condition
          icon(format: CODE)
        }
        forecast {
          days(limit: ${this.config.maxNumberOfDays}) {
            time
            sunriseTime
            sunsetTime
            parts {
              day {
                minTemperature
                maxTemperature
                condition
                icon(format: CODE)
              }
            }
          }
          hours(first: ${this.config.maxHourlyForecastEntries}) {
            edges {
              node {
                time
                temperature
                condition
                icon(format: CODE)
                feelsLike
              }
            }
          }
        }
      }
    }`
  },

  /**
   * Handle socket notifications from node helper
   */
  socketNotificationReceived(notification, payload) {
    if (notification === 'YANDEX_WEATHER_DATA') {
      this.processWeatherData(payload)
      // Schedule next update at remaining time if data came from cache,
      // or at a full interval if it was a live fetch.
      // Note: if cacheAge is negative (clock skew), Math.max clamps to 0.
      const delay = payload.fromCache
        ? Math.max(0, this.config.updateInterval - payload.cacheAge)
        : this.config.updateInterval
      this.scheduleUpdate(delay)
    } else if (notification === 'YANDEX_WEATHER_ERROR') {
      this.processError(payload)
      this.scheduleUpdate()
    }
  },

  /**
   * Process weather data from API
   */
  processWeatherData(payload) {
    const { data } = payload

    if (!data || !data.weatherByPoint) {
      Log.error('YandexWeather: Invalid data structure')
      return
    }

    this.weatherData = data.weatherByPoint
    this.forecastData = data.weatherByPoint.forecast
    this.hourlyData = data.weatherByPoint.forecast
    this.loaded = true
    this.error = null
    this.lastUpdated = new Date(Date.now() - (payload.cacheAge || 0))

    this.updateDom(this.config.animationSpeed)
  },

  /**
   * Process error from API
   */
  processError(payload) {
    Log.error('YandexWeather: Error -', payload.error)
    if (this.loaded) {
      // Keep showing existing data, don't replace with error screen
      return
    }
    this.error = payload.error
    this.updateDom(this.config.animationSpeed)
  },

  /**
   * Override dom generator
   */
  getDom() {
    const wrapper = document.createElement('div')
    wrapper.className = 'yandexweather'
    if (this.config.maxWidth) {
      wrapper.style.maxWidth = this.config.maxWidth
    }

    // Show error if present
    if (this.error) {
      wrapper.innerHTML = `<div class="dimmed light small">${this.translate('ERROR')}: ${this.error}</div>`
      return wrapper
    }

    // Show loading message
    if (!this.loaded) {
      wrapper.innerHTML = `<div class="dimmed light small">${this.translate('LOADING')}</div>`
      return wrapper
    }

    // Show API key missing message
    if (!this.config.apiKey) {
      wrapper.innerHTML = `<div class="dimmed light small">${this.translate('API_KEY_MISSING')}</div>`
      return wrapper
    }

    // Top-right corner: last updated timestamp and next sunrise/sunset
    if (this.lastUpdated) {
      const topRight = document.createElement('div')
      topRight.className = 'top-right'

      const updatedEl = document.createElement('div')
      updatedEl.className = 'last-updated dimmed xsmall'
      updatedEl.innerHTML = `${this.translate('UPDATED')} ${moment(this.lastUpdated).format('DD.MM HH:mm')}`
      topRight.appendChild(updatedEl)

      const sunEventEl = this.renderSunEvent()
      if (sunEventEl) {
        topRight.appendChild(sunEventEl)
      }

      wrapper.appendChild(topRight)
    }

    // Create current weather section
    if (this.weatherData && this.weatherData.now) {
      wrapper.appendChild(this.renderCurrentWeather())
    }

    // Create forecast section
    if (this.config.showForecast && this.forecastData && this.forecastData.days) {
      wrapper.appendChild(this.renderForecast())
    }

    // Create hourly forecast section
    if (this.config.showHourlyForecast && this.hourlyData && this.hourlyData.hours && this.hourlyData.hours.edges) {
      wrapper.appendChild(this.renderHourlyForecast())
    }

    return wrapper
  },

  /**
   * Render current weather
   */
  renderCurrentWeather() {
    const current = this.weatherData.now
    const wrapper = document.createElement('div')
    wrapper.className = 'current-weather'

    // Temperature
    const tempWrapper = document.createElement('div')
    tempWrapper.className = 'large light'

    const temperature = this.config.roundTemp ? Math.round(current.temperature) : current.temperature.toFixed(1)
    tempWrapper.innerHTML = `${temperature}°`

    // Weather icon
    const iconClass = this.convertWeatherType(current.condition, current.icon)
    const icon = document.createElement('span')
    icon.className = `wi ${this.getWeatherIconClass(iconClass)}`
    if (this.config.colored) {
      icon.classList.add('colored')
    }

    // Feels like temperature
    let feelsLikeText = ''
    if (this.config.showFeelsLike && current.feelsLike !== undefined) {
      const feelsLike = this.config.roundTemp ? Math.round(current.feelsLike) : current.feelsLike.toFixed(1)
      feelsLikeText = ` (${this.translate('FEELS_LIKE')} ${feelsLike}°)`
    }

    // Main row: icon + temperature
    const mainRow = document.createElement('div')
    mainRow.className = 'main-row'
    mainRow.appendChild(icon)
    mainRow.appendChild(tempWrapper)

    wrapper.appendChild(mainRow)

    // Additional info
    const infoWrapper = document.createElement('div')
    infoWrapper.className = 'normal light small'

    const infoParts = []

    // Description
    if (this.config.showDescription) {
      infoParts.push(this.translate(`CONDITION_${current.condition.toUpperCase().replace(/-/g, '_')}`))
    }

    // Feels like
    if (feelsLikeText) {
      infoParts.push(feelsLikeText)
    }

    // Humidity (not available in free tier)
    // if (this.config.showHumidity && current.humidity) {
    //   infoParts.push(`${this.translate("HUMIDITY")}: ${current.humidity}%`)
    // }

    // Wind
    if (this.config.showWind) {
      infoParts.push(`${this.translate('WIND')}: ${current.windSpeed.toFixed(1)} ${this.translate('WIND_UNIT')}`)
    }

    infoWrapper.innerHTML = infoParts.join(' | ')
    wrapper.appendChild(infoWrapper)

    return wrapper
  },

  /**
   * Find the next upcoming sun event (sunrise or sunset)
   *
   * Before today's sunrise  -> today's sunrise
   * Before today's sunset   -> today's sunset
   * After today's sunset    -> tomorrow's sunrise
   *
   * @returns {object|null} { type: 'sunrise'|'sunset', time: moment } or null
   */
  getNextSunEvent() {
    const days = this.forecastData && this.forecastData.days
    if (!days || days.length === 0) {
      return null
    }

    // Build candidate events in chronological order.
    // Times are parsed with parseZone() so the wall-clock time from the
    // response (in the location's own timezone) is kept regardless of the
    // timezone the mirror itself runs in.
    const candidates = []
    const pushAll = (day) => {
      if (!day) return
      if (day.sunriseTime) {
        candidates.push({ type: 'sunrise', time: moment.parseZone(day.sunriseTime) })
      }
      if (day.sunsetTime) {
        candidates.push({ type: 'sunset', time: moment.parseZone(day.sunsetTime) })
      }
    }
    pushAll(days[0])
    pushAll(days[1])

    const now = moment()
    for (const candidate of candidates) {
      if (candidate.time.isAfter(now)) {
        return candidate
      }
    }
    return null
  },

  /**
   * Render the next sunrise/sunset event
   *
   * @returns {HTMLElement|null}
   */
  renderSunEvent() {
    if (!this.config.showSunriseSunset) {
      return null
    }

    const event = this.getNextSunEvent()
    if (!event) {
      return null
    }

    const el = document.createElement('div')
    el.className = `sun-event normal light ${this.config.tableClass}`
    const iconClass = event.type === 'sunrise' ? 'wi-sunrise' : 'wi-sunset'
    const label = this.translate(event.type === 'sunrise' ? 'SUNRISE' : 'SUNSET')
    el.innerHTML = `<span class="wi ${iconClass}"></span> ${label} ${event.time.format('HH:mm')}`

    return el
  },

  /**
   * Render forecast
   */
  renderForecast() {
    const wrapper = document.createElement('table')
    wrapper.className = `forecast-table ${this.config.tableClass}`

    for (let i = 0; i < this.forecastData.days.length; i++) {
      const day = this.forecastData.days[i]
      const dayPart = day.parts.day

      const row = document.createElement('tr')
      if (this.config.fade && this.config.fadePoint < 1) {
        if (this.config.fadePoint < 0) {
          this.config.fadePoint = 0
        }
        const startFade = this.forecastData.days.length * this.config.fadePoint
        if (i >= startFade) {
          row.style.opacity = 1 - (i - startFade) / (this.forecastData.days.length - startFade)
        }
      }

      // Date
      const dateCell = document.createElement('td')
      dateCell.className = 'day'
      const date = moment(day.time)
      dateCell.innerHTML = i === 0 ? this.translate('TODAY') : date.format('ddd')
      row.appendChild(dateCell)

      // Icon
      const iconCell = document.createElement('td')
      iconCell.className = 'icon'
      const iconClass = this.convertWeatherType(dayPart.condition, dayPart.icon)
      const icon = document.createElement('span')
      icon.className = `wi ${this.getWeatherIconClass(iconClass)}`
      if (this.config.colored) {
        icon.classList.add('colored')
      }
      iconCell.appendChild(icon)
      row.appendChild(iconCell)

      // Max temp
      const maxTempCell = document.createElement('td')
      maxTempCell.className = 'max-temp'
      const maxTemp = this.config.roundTemp ? Math.round(dayPart.maxTemperature) : dayPart.maxTemperature.toFixed(1)
      maxTempCell.innerHTML = `${maxTemp}°`
      row.appendChild(maxTempCell)

      // Min temp
      const minTempCell = document.createElement('td')
      minTempCell.className = 'min-temp dimmed'
      const minTemp = this.config.roundTemp ? Math.round(dayPart.minTemperature) : dayPart.minTemperature.toFixed(1)
      minTempCell.innerHTML = `${minTemp}°`
      row.appendChild(minTempCell)

      wrapper.appendChild(row)
    }

    return wrapper
  },

  /**
   * Render hourly forecast
   */
  renderHourlyForecast() {
    const wrapper = document.createElement('table')
    wrapper.className = `hourly-table ${this.config.tableClass}`

    for (let i = 0; i < this.hourlyData.hours.edges.length; i++) {
      const hour = this.hourlyData.hours.edges[i].node

      const row = document.createElement('tr')

      // Time
      const timeCell = document.createElement('td')
      timeCell.className = 'time'
      timeCell.innerHTML = moment(hour.time).format('HH:00')
      row.appendChild(timeCell)

      // Icon
      const iconCell = document.createElement('td')
      iconCell.className = 'icon'
      const iconClass = this.convertWeatherType(hour.condition, hour.icon)
      const icon = document.createElement('span')
      icon.className = `wi ${this.getWeatherIconClass(iconClass)}`
      if (this.config.colored) {
        icon.classList.add('colored')
      }
      iconCell.appendChild(icon)
      row.appendChild(iconCell)

      // Temperature
      const tempCell = document.createElement('td')
      tempCell.className = 'temp'
      const temp = this.config.roundTemp ? Math.round(hour.temperature) : hour.temperature.toFixed(1)
      tempCell.innerHTML = `${temp}°`
      row.appendChild(tempCell)

      wrapper.appendChild(row)
    }

    return wrapper
  },

  /**
   * Convert Yandex weather condition to icon class
   */
  convertWeatherType(condition, icon) {
    // Normalize condition: lowercase and replace underscores with hyphens
    const normalizedCondition = condition ? condition.toLowerCase().replace(/_/g, '-') : ''
    const isNight = icon && icon.includes('n')

    const weatherTypes = {
      'clear': isNight ? 'night-clear' : 'day-sunny',
      'partly-cloudy': isNight ? 'night-partly-cloudy' : 'day-cloudy',
      'cloudy': 'cloudy',
      'overcast': 'cloudy',
      'drizzle': 'rain',
      'light-rain': 'rain',
      'rain': 'rain',
      'moderate-rain': 'rain',
      'heavy-rain': 'rain',
      'continuous-heavy-rain': 'rain',
      'sleet': 'sleet',
      'showers': 'showers-day',
      'wet-snow': 'snow',
      'light-snow': 'snow',
      'snow': 'snow',
      'snow-showers': 'snow',
      'snowfall': 'snow',
      'hail': 'hail',
      'thunderstorm': 'thunderstorm',
      'thunderstorm-with-rain': 'thunderstorm',
      'thunderstorm-with-hail': 'thunderstorm'
    }

    return weatherTypes[normalizedCondition] || 'na'
  },

  /**
   * Get weather icon CSS class
   */
  getWeatherIconClass(iconType) {
    return `wi-${iconType}`
  },
})
