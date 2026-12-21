import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

// Release signing: read from /root/iloveyoupdf-keys/keystore.properties (outside the repo), or
// from the file named by ILOVEYOUPDF_KEYSTORE_PROPERTIES. Keys: storeFile, storePassword,
// keyAlias, keyPassword. Without it the release build falls back to the debug key.
val keystorePropsFile = file(
    System.getenv("ILOVEYOUPDF_KEYSTORE_PROPERTIES") ?: "/root/iloveyoupdf-keys/keystore.properties"
)
val keystoreProperties = Properties().apply {
    if (keystorePropsFile.isFile) keystorePropsFile.inputStream().use { load(it) }
}
// In CI the values come from env vars instead (ANDROID_KEYSTORE_FILE, ANDROID_KEYSTORE_PASSWORD,
// ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD); they win over the file when set.
mapOf(
    "storeFile" to "ANDROID_KEYSTORE_FILE",
    "storePassword" to "ANDROID_KEYSTORE_PASSWORD",
    "keyAlias" to "ANDROID_KEY_ALIAS",
    "keyPassword" to "ANDROID_KEY_PASSWORD",
).forEach { (key, env) -> System.getenv(env)?.takeIf { it.isNotBlank() }?.let { keystoreProperties.setProperty(key, it) } }
val hasReleaseSigning = listOf("storeFile", "storePassword", "keyAlias", "keyPassword")
    .all { !keystoreProperties.getProperty(it).isNullOrBlank() }

// Base URL of the iloveyoupdf API (the site). Override with -PapiBaseUrl=https://... at build time;
// users can also change it in Settings.
val apiBaseUrl: String = (findProperty("apiBaseUrl") as String?) ?: "http://38.49.216.109:3080"

// Robolectric's runtime for SDK 35, resolved by Gradle so CI never hits Maven Central's rate limit
// from inside a test (HTTP 429); the copy goes where robolectric.offline looks for it.
val robolectricRuntime: Configuration by configurations.creating
dependencies { robolectricRuntime("org.robolectric:android-all-instrumented:15-robolectric-13954326-i7") }
val robolectricDeps = layout.buildDirectory.dir("robolectric-deps")
val copyRobolectricJars = tasks.register<Copy>("copyRobolectricJars") {
    from(robolectricRuntime)
    into(robolectricDeps)
}

android {
    namespace = "com.chethan616.clearpdf"
    compileSdk = 36
    buildToolsVersion = "36.1.0"

    defaultConfig {
        applicationId = "com.iloveyoupdf.app"
        minSdk = 23
        targetSdk = 36
        versionCode = 16
        versionName = "0.10.1"
        buildConfigField("String", "API_BASE_URL", "\"$apiBaseUrl\"")
        // One universal APK for phones (ARM 32/64) and x86_64 emulators; 32-bit x86 is dropped.
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a", "x86_64") }
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("storePassword")
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            signingConfig = if (hasReleaseSigning) signingConfigs.getByName("release") else {
                logger.warn("iloveyoupdf: no release keystore found, signing release with the debug key.")
                signingConfigs.getByName("debug")
            }
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            vcsInfo.include = false
        }
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
    testOptions {
        unitTests.isReturnDefaultValues = true
        unitTests.isIncludeAndroidResources = true
        unitTests.all {
            it.maxHeapSize = "1024m"
            it.systemProperty("robolectric.pixelCopyRenderMode", "hardware")
            // The live API test runs only when asked: -PliveApi=true
            it.systemProperty("liveApi", (project.findProperty("liveApi") as String?) ?: "false")
            it.systemProperty("apiBaseUrl", apiBaseUrl)
            it.systemProperty("roborazzi.test.record", "true")
            // Robolectric's Android jar comes through Gradle (cached in CI), not fetched at test time.
            it.dependsOn(copyRobolectricJars)
            it.systemProperty("robolectric.offline", "true")
            it.systemProperty("robolectric.dependency.dir", robolectricDeps.get().asFile.absolutePath)
            it.systemProperty("roborazzi.output.dir", rootProject.file("docs/screenshots").absolutePath)
        }
    }
    packaging {
        resources {
            excludes += arrayOf(
                "DebugProbesKt.bin",
                "kotlin-tooling-metadata.json",
                "kotlin/**",
                "META-INF/*.version",
                "META-INF/**/LICENSE.txt",
                "META-INF/DEPENDENCIES",
                "META-INF/INDEX.LIST",
                "META-INF/LICENSE",
                "META-INF/LICENSE.md",
                "META-INF/NOTICE",
                "META-INF/NOTICE.md",
                // Post-quantum tables of BouncyCastle (Picnic, SIKE): never used for PDF crypto.
                "org/bouncycastle/pqc/crypto/picnic/**",
                "org/bouncycastle/pqc/crypto/sike/**"
            )
        }
    }
    dependenciesInfo {
        includeInApk = false
        includeInBundle = false
    }
    lint {
        checkReleaseBuilds = false
        abortOnError = true
        baseline = file("lint-baseline.xml")
    }
}

kotlin {
    jvmToolchain(21)
    compilerOptions {
        freeCompilerArgs.addAll("-Xlambdas=class")
    }
}

dependencies {
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.18.1")
    testImplementation("androidx.test:core:1.6.1")
    testImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.10.2")
    testImplementation(platform("androidx.compose:compose-bom:2025.12.00"))
    testImplementation("androidx.compose.ui:ui-test-junit4")
    testImplementation("io.github.takahirom.roborazzi:roborazzi:1.50.0")
    testImplementation("io.github.takahirom.roborazzi:roborazzi-compose:1.50.0")
    debugImplementation("androidx.compose.ui:ui-test-manifest")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("androidx.core:core-splashscreen:1.0.1")
    implementation(libs.androidx.core.ktx)
    // Per-app language (LocaleHelper). Declared directly: the play / foss builds used to get it
    // only transitively through Google's libraries, which the F-Droid build doesn't have.
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.compose.foundation)
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.material.ripple)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons.extended)
    implementation(libs.kyant.shapes)
    implementation(libs.androidx.navigation.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.kotlinx.serialization.json)
    implementation(project(":backdrop"))
    implementation(project(":pdf-core"))
    implementation(project(":ocr-core"))
    // Apache POI provides legacy .doc/.xls/.ppt text extraction. It is Apache-2.0
    // licensed; see THIRD_PARTY_NOTICES.md for redistribution requirements.
    implementation("org.apache.poi:poi:3.17")
    implementation("org.apache.poi:poi-scratchpad:3.17")
    
    // PdfBox-Android — needed by PdfViewerViewModel for native PDF overlay export
    implementation(libs.pdfbox.android)

    // ML Kit Document Scanner & Camera
    implementation(libs.play.services.mlkit.scanner)
    implementation(libs.camerax.core)
    implementation(libs.camerax.camera2)
    implementation(libs.camerax.lifecycle)
    implementation(libs.camerax.view)
    implementation(libs.coil.compose)
    implementation(libs.acccompanist.permissions)
    implementation("androidx.documentfile:documentfile:1.0.1")

    // Image editor: GPUImage (upstream 2.1.0, ~0.2 MB; the T8RIN 8.x fork needs compileSdk 37
    // + desugaring and drags in androidx.core 1.19) for GL adjustments/filters, EXIF read/strip,
    // and ML Kit subject segmentation for auto background removal (API 24+, gated at runtime;
    // isolated behind BackgroundRemover so a FOSS flavor can swap it out).
    implementation(libs.gpuimage)
    implementation(libs.androidx.exifinterface)
    implementation(libs.mlkit.subject.segmentation)
    implementation(libs.mlkit.text.recognition)
    // A real XmlPullParser for JVM tests; android.jar only carries stubs of it.
    testImplementation("net.sf.kxml:kxml2:2.3.0")

    // Optional Office engine (powered by LibreOffice) — installer differs per distribution.
    implementation(libs.androidx.work.runtime.ktx)
    implementation(libs.androidx.glance.appwidget)
    implementation(libs.xz)

    // Saved signatures, encrypted on the device: EncryptedFile + master key in the Android Keystore.
    implementation("androidx.security:security-crypto:1.1.0-alpha06")
    // "Enviar para o computador": Google's code scanner reads the site's QR with its own UI, so
    // the app needs no camera permission for it (Play services downloads the module on demand).
    implementation("com.google.android.gms:play-services-code-scanner:16.1.0")
    // "Notas e boletos": reads boleto (ITF), DANFE (Code 128) and NFC-e (QR) codes in picked photos/PDF pages, on the device
    implementation("com.google.android.gms:play-services-mlkit-barcode-scanning:18.3.1")
    // "XML para DANFE": QR Code of the NFC-e drawn on the device (encoder only, Apache-2.0)
    implementation("com.google.zxing:core:3.5.3")
    // Vault: files encrypted at rest with Tink (streaming AEAD), keyset wrapped by an Android
    // Keystore master key. Apache-2.0, fully offline.
    implementation("com.google.crypto.tink:tink-android:1.15.0")
}
