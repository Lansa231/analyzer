package lk.wellala.portal

import android.content.Context
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject

private const val SITE = "https://wellbiopaper.lk"
private const val KEY = "AIzaSyDMg2pV6BZZi0dFCfteM1BSx_0Ac3P43s8" // public Firebase web key

/** Same Firebase accounts and same /api permission rules as the website. Call off the main thread. */
class Repository(context: Context) {
    private val prefs = context.getSharedPreferences("session", Context.MODE_PRIVATE)
    private val http = OkHttpClient()
    private var token: String? = null
    private var tokenAt = 0L
    val signedIn get() = prefs.contains("refresh")

    private fun post(url: String, body: JSONObject, auth: Boolean = false): JSONObject {
        val request = Request.Builder().url(url).header("Referer", "$SITE/")
            .post(body.toString().toRequestBody("application/json".toMediaType()))
        if (auth) token?.let { request.header("Authorization", "Bearer $it") }
        http.newCall(request.build()).execute().use { r ->
            val json = JSONObject(r.body!!.string())
            if (!r.isSuccessful) {
                val e = json.opt("error")
                error(if (e is JSONObject) e.optString("message") else e?.toString() ?: "Request failed")
            }
            return json
        }
    }
    private fun api(vararg pairs: Pair<String, Any>) = post("$SITE/api", JSONObject(mapOf(*pairs)), true)
    private fun firebase(method: String, body: JSONObject) =
        post("https://identitytoolkit.googleapis.com/v1/accounts:$method?key=$KEY", body)

    fun login(id: String, password: String) {
        val email = if ("@" in id) id else api("op" to "loginemail", "ident" to id.uppercase(), "password" to password)
            .optString("email").ifEmpty { error("Wrong NIC/barcode or password") }
        val a = firebase("signInWithPassword", JSONObject().put("email", email).put("password", password).put("returnSecureToken", true))
        prefs.edit().putString("refresh", a.getString("refreshToken")).apply()
    }
    fun resetPassword(email: String) { firebase("sendOobCode", JSONObject().put("requestType", "PASSWORD_RESET").put("email", email)) }
    fun logout() { prefs.edit().clear().apply(); token = null }

    private fun refreshToken(): String {
        val a = post("https://securetoken.googleapis.com/v1/token?key=$KEY",
            JSONObject().put("grant_type", "refresh_token").put("refresh_token", prefs.getString("refresh", "")))
        token = a.getString("id_token")
        tokenAt = System.currentTimeMillis()
        return a.getString("user_id")
    }

    /** Any API operation; renews the sign-in token before it expires. */
    fun call(vararg pairs: Pair<String, Any>): JSONObject {
        if (System.currentTimeMillis() - tokenAt > 50 * 60_000) refreshToken()
        return api(*pairs)
    }

    fun marksFor(paper: String, role: String, center: String): List<JSONObject> {
        if (role == "examiners") {
            val rows = call("op" to "examinermarks", "pid" to paper).getJSONArray("rows")
            return List(rows.length()) { rows.getJSONObject(it) }
        }
        if (System.currentTimeMillis() - tokenAt > 50 * 60_000) refreshToken()
        val all = if (role == "admins") list("marks", "pid", paper) else list("marks", "center", center)
        return all.filter { it.optString("pid") == paper }
    }

    /** Developer: record attendance and the mark, the same way the website does. */
    fun saveMark(paper: JSONObject, barcode: String, mark: Double, centerOverride: String): String {
        val pid = paper.getString("id")
        val max = paper.optDouble("max", 100.0)
        require(mark in 0.0..max) { "Mark must be 0 to $max" }
        if (System.currentTimeMillis() - tokenAt > 50 * 60_000) refreshToken()
        val s = list("students", "barcode", barcode).firstOrNull() ?: list("pending", "barcode", barcode).firstOrNull()
            ?: error("Barcode not found")
        val batch = paper.optString("batch").ifEmpty { "2027 A/L" }
        check(s.optString("batch").ifEmpty { "2027 A/L" } == batch) { "Student is in another batch" }
        val key = s.optString("skey").ifEmpty { s.optString("nic") }.ifEmpty { s.getString("id") }
        val name = s.optString("fullName")
        val center = centerOverride.ifBlank { s.optString("center") }
        val base = JSONObject().put("pid", pid).put("nic", key).put("name", name).put("center", center)
        val attendance = JSONObject(base.toString()).put("barcode", barcode).put("batch", batch)
            .put("byRole", "developer").put("at", System.currentTimeMillis())
        call("op" to "set", "col" to "attendance", "id" to "${pid}_$key", "data" to attendance, "merge" to true)
        call("op" to "set", "col" to "marks", "id" to "${pid}_$key", "data" to base.put("mark", mark))
        return "$name: $mark saved"
    }

    fun rows(col: String, center: String? = null): List<JSONObject> {
        if (System.currentTimeMillis() - tokenAt > 50 * 60_000) refreshToken()
        return list(col, center)
    }

    fun markPresent(paper: JSONObject, barcode: String, data: Data): String {
        val center = if (data.role == "admins") null else data.me.optString("center")
        val s = (if (center == null) rows("students") else data.students).firstOrNull { it.optString("barcode").equals(barcode, true) }
            ?: rows("pending", center).firstOrNull { it.optString("barcode").equals(barcode, true) }
            ?: error("Barcode not found in your center")
        val batch = paper.optString("batch").ifEmpty { "2027 A/L" }
        check(s.optString("batch").ifEmpty { "2027 A/L" } == batch) { "Student is in another batch" }
        val key = s.optString("skey").ifEmpty { s.optString("nic") }.ifEmpty { s.getString("id") }
        val pid = paper.getString("id")
        val record = JSONObject().put("pid", pid).put("nic", key).put("barcode", barcode).put("name", s.optString("fullName"))
            .put("center", center ?: s.optString("center")).put("batch", batch)
            .put("by", data.me.optString("fullName")).put("byRole", if (center == null) "developer" else "teacher")
            .put("at", System.currentTimeMillis())
        call("op" to "set", "col" to "attendance", "id" to "${pid}_$key", "data" to record, "merge" to true)
        return "${s.optString("fullName")} marked present"
    }

    /** Dropdown values, readable before login: centers and payment methods. */
    fun lists(): Pair<List<String>, List<String>> {
        val d = api("op" to "get", "col" to "settings", "id" to "lists").optJSONObject("data")
        fun read(key: String) = d?.optJSONArray(key)?.let { a -> List(a.length()) { a.getString(it) } }.orEmpty()
        return read("centers") to read("payMethods")
    }

    /** Same steps as the website's sign-up, with the account removed again if saving fails. */
    fun register(form: JSONObject, password: String) {
        val nic = form.getString("nic")
        val bc = form.getString("barcode")
        val email = form.getString("email")
        token = null
        val check = api("op" to "signupcheck", "nic" to nic, "barcode" to bc)
        kotlin.check(!check.optBoolean("nicTaken")) { "An account with this NIC already exists" }
        kotlin.check(!check.optBoolean("bcTaken")) { "An account with this barcode already exists" }
        val key = if (check.isNull("pendingKey")) nic else check.getString("pendingKey")
        val account = firebase("signUp", JSONObject().put("email", email).put("password", password).put("returnSecureToken", true))
        val uid = account.getString("localId")
        token = account.getString("idToken")
        tokenAt = System.currentTimeMillis()
        try {
            form.put("skey", key).put("verified", false).put("createdAt", JSONObject().put("__ts", true))
            api("op" to "set", "col" to "students", "id" to uid, "data" to form)
            val index = JSONObject().put("uid", uid).put("email", email).put("skey", key)
            api("op" to "set", "col" to "nics", "id" to nic, "data" to index)
            api("op" to "set", "col" to "barcodes", "id" to bc, "data" to index)
        } catch (e: Exception) {
            runCatching { firebase("delete", JSONObject().put("idToken", token)) }
            token = null
            throw e
        }
        for (id in listOf(nic, "BC$bc")) runCatching { api("op" to "delete", "col" to "pending", "id" to id) }
        prefs.edit().putString("refresh", account.getString("refreshToken")).apply()
    }

    fun load(): Data {
        val uid = refreshToken()
        var role = ""
        var me = JSONObject()
        for (col in listOf("admins", "teachers", "examiners", "students")) {
            val d = runCatching { api("op" to "get", "col" to col, "id" to uid).optJSONObject("data") }.getOrNull()
            if (d != null) { role = col; me = d; break }
        }
        check(role.isNotEmpty()) { "No profile found for this account" }
        check(role == "admins" || role == "students" || me.optBoolean("verified")) { "Waiting for developer approval" }

        val papers = list("papers", null).sortedByDescending { it.optString("date") }
        var results = emptyList<Result>()
        var students = emptyList<JSONObject>()
        if (role == "students") {
            val marks = api("op" to "mymarks").optJSONObject("marks") ?: JSONObject()
            results = papers.mapNotNull { p ->
                val v = marks.opt(p.getString("id"))
                val mark = ((v as? JSONObject)?.opt("mark") ?: v) as? Number
                mark?.let { Result(p.optString("title"), p.optString("date"), it.toDouble(), p.optDouble("max", 100.0)) }
            }
        } else students = list("students", if (role == "admins") null else me.optString("center"))
        return Data(role, me, results, students, papers)
    }
    private fun list(col: String, center: String?) = list(col, "center", center)
    private fun list(col: String, field: String, value: String?): List<JSONObject> {
        val where = JSONArray()
        if (value != null) where.put(JSONObject().put("f", field).put("op", "==").put("v", value))
        val docs = api("op" to "list", "col" to col, "where" to where).getJSONArray("docs")
        return List(docs.length()) { docs.getJSONObject(it).let { d -> d.getJSONObject("data").put("id", d.getString("id")) } }
    }
}

data class Result(val title: String, val date: String, val mark: Double, val max: Double) {
    val percent get() = if (max > 0) (mark / max).toFloat().coerceIn(0f, 1f) else 0f
}
data class Data(val role: String, val me: JSONObject, val results: List<Result>, val students: List<JSONObject>, val papers: List<JSONObject>)
