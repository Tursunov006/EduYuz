plugins {
    id("com.android.application")
}

android {
    namespace = "uz.eduyuz.crm"
    compileSdk = 35

    defaultConfig {
        applicationId = "uz.eduyuz.crm"
        minSdk = 23
        // Play Console talab qiladigan eng yangi target API ni tekshiring (hozir 35, yangilanishi mumkin)
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    // Trusted Web Activity: Chrome ichida to'liq ekranli, brauzer paneli yo'q ilova
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.5.0")
}
