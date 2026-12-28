<?php
/**
 * inc/Helpers/logique-commune.php
 *
 * Outils partagés des fonctions communes array|WP_Error (rattrapage du lot fiches en grille, 09/12/2026) :
 * une même logique sert au handler AJAX et à la route REST cuisine/v1/app/…, sans changer le format des réponses
 * AJAX d'origine. Erreur : WP_Error avec data.status (code HTTP du REST), data.ajax_statut (code HTTP qu'envoyait
 * l'AJAX, null = 200 comme avant) et data.reponse (tableau exact que recevait wp_send_json_error).
 */

if (!defined('ABSPATH')) {
    exit;
}

/** Erreur d'une fonction commune, avec la réponse d'erreur AJAX d'origine. */
function cuisine_logique_erreur($message, $statut = null, array $extra = [], $code = 'cuisine_erreur')
{
    return new WP_Error($code, (string) $message, [
        'status'      => $statut ? (int) $statut : 400,
        'ajax_statut' => $statut ? (int) $statut : null,
        'reponse'     => ['message' => (string) $message] + $extra,
    ]);
}

/**
 * Lot header H7 : refus d'une fonction commune dont l'AJAX d'origine répondait en HTTP 200. Le REST reçoit le vrai code
 * ($statut_rest : 400, 403, 404, 500…), l'AJAX garde exactement son ancienne réponse ($reponse_ajax : chaîne ou tableau,
 * null = ['message' => $message]) et son code 200.
 */
function cuisine_logique_refus($message, $statut_rest = 400, $reponse_ajax = null, $code = 'cuisine_erreur')
{
    return new WP_Error($code, (string) $message, [
        'status'      => (int) $statut_rest,
        'ajax_statut' => null,
        'reponse'     => $reponse_ajax === null ? ['message' => (string) $message] : $reponse_ajax,
    ]);
}

/** Erreur levée au fond d'une logique longue (remplace un wp_send_json_error) ; attrapée par cuisine_logique_appel. */
class Cuisine_Logique_Erreur extends Exception
{
    public $donnees;
    public $statut;

    public function __construct(array $donnees, $statut = null)
    {
        parent::__construct((string) ($donnees['message'] ?? ''));
        $this->donnees = $donnees;
        $this->statut  = $statut;
    }
}

/** Lève une Cuisine_Logique_Erreur avec le tableau qu'aurait envoyé wp_send_json_error(). */
function cuisine_logique_echec(array $donnees, $statut = null)
{
    throw new Cuisine_Logique_Erreur($donnees, $statut);
}

/** Exécute une logique qui peut lever Cuisine_Logique_Erreur : array|WP_Error. */
function cuisine_logique_appel(callable $logique, ...$args)
{
    try {
        return $logique(...$args);
    } catch (Cuisine_Logique_Erreur $e) {
        $code = isset($e->donnees['code']) && is_string($e->donnees['code']) ? $e->donnees['code'] : 'cuisine_erreur';
        return new WP_Error($code, $e->getMessage(), [
            'status'      => $e->statut ? (int) $e->statut : 400,
            'ajax_statut' => $e->statut ? (int) $e->statut : null,
            'reponse'     => $e->donnees,
        ]);
    }
}

/** Réponse AJAX d'une fonction commune : succès tel quel ; erreur avec le tableau et le code HTTP d'origine. */
function cuisine_logique_ajax($resultat)
{
    if (is_wp_error($resultat)) {
        $d = (array) $resultat->get_error_data();
        wp_send_json_error($d['reponse'] ?? ['message' => $resultat->get_error_message()], $d['ajax_statut'] ?? null);
    }
    wp_send_json_success($resultat);
}

/** Réponse REST d'une fonction commune : WP_Error { code, message, data: { status } } ou données. */
function cuisine_logique_rest($resultat, $status = 200)
{
    if (is_wp_error($resultat)) {
        $d = (array) $resultat->get_error_data();
        // Lot header H7 : la réponse AJAX d'origine peut être une simple chaîne (wp_send_json_error('…')) : rien à ajouter
        $reponse = is_array($d['reponse'] ?? null) ? $d['reponse'] : [];
        return new WP_Error($resultat->get_error_code(), $resultat->get_error_message(), array_diff_key($d, ['ajax_statut' => 1, 'reponse' => 1]) + array_diff_key($reponse, ['message' => 1, 'code' => 1]));
    }
    return new WP_REST_Response($resultat, $status);
}


//=========================================================================================//
// Lot REST site 1 (C-1312-05) : même mécanisme que le chat (Cuisine_Chat_Refus), pour les autres actions.
// Une logique commune reçoit $in (forme de $_POST, valeurs « slashées » comme $_POST), renvoie cuisine_ok($donnees)
// ou lève Cuisine_Refus via cuisine_refus($reponse_ajax, $statut_ajax, $statut_rest). cuisine_ajax() rend la réponse
// AJAX d'origine (même texte ou tableau, même code HTTP) ; cuisine_rest() rend les données en succès ou un WP_Error.
//=========================================================================================//

class Cuisine_Refus extends Exception
{
    public $donnees;
    public $statut_ajax;
    public $statut_rest;

    public function __construct($donnees, $statut_ajax = null, $statut_rest = 400)
    {
        parent::__construct(is_array($donnees) ? (string) ($donnees['message'] ?? '') : (string) $donnees);
        $this->donnees     = $donnees;
        $this->statut_ajax = $statut_ajax ? (int) $statut_ajax : null;
        $this->statut_rest = $statut_rest ? (int) $statut_rest : 400;
    }
}

/** Refus d'une logique commune : $donnees = réponse AJAX d'origine (texte ou tableau). Ne revient pas. */
function cuisine_refus($donnees, $statut_ajax = null, $statut_rest = 400)
{
    throw new Cuisine_Refus($donnees, $statut_ajax, $statut_rest);
}

/** Succès d'une logique commune (null = succès sans données, comme wp_send_json_success()). */
function cuisine_ok($donnees = null)
{
    return ['donnees' => $donnees];
}

/** Exécute une logique commune : ['donnees' => …] ou WP_Error (data : status REST, ajax_statut, reponse AJAX). */
function cuisine_executer($logique, array $in)
{
    try {
        $resultat = call_user_func($logique, $in);
    } catch (Cuisine_Refus $e) {
        $code = is_array($e->donnees) && isset($e->donnees['code']) && is_string($e->donnees['code']) ? $e->donnees['code'] : 'cuisine_refus';
        return new WP_Error($code, $e->getMessage(), ['status' => $e->statut_rest, 'ajax_statut' => $e->statut_ajax, 'reponse' => $e->donnees]);
    }
    return is_array($resultat) && array_key_exists('donnees', $resultat) ? $resultat : ['donnees' => null];
}

/** Handler AJAX : même réponse qu'avant (wp_send_json_success / wp_send_json_error avec le même code HTTP). */
function cuisine_ajax($logique, array $in)
{
    $resultat = cuisine_executer($logique, $in);
    if (is_wp_error($resultat)) {
        $d = (array) $resultat->get_error_data();
        wp_send_json_error($d['reponse'], $d['ajax_statut']);
    }
    wp_send_json_success($resultat['donnees']);
}

/** Route REST : données en succès, sinon { code, message, data: { status, … } } (les autres clés d'un refus tableau suivent). */
function cuisine_rest($logique, array $in, $status = 200)
{
    $resultat = cuisine_executer($logique, $in);
    if (is_wp_error($resultat)) {
        $d     = (array) $resultat->get_error_data();
        $extra = is_array($d['reponse']) ? array_diff_key($d['reponse'], ['message' => 1, 'code' => 1]) : [];
        return new WP_Error($resultat->get_error_code(), $resultat->get_error_message(), ['status' => $d['status']] + $extra);
    }
    return new WP_REST_Response($resultat['donnees'], $status);
}
